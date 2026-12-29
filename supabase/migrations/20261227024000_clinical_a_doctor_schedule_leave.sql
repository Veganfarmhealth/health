-- Clinical A Feature 10: clinic-specific doctor allocation and auditable leave.
-- No queue, triage, emergency or network tables are altered.
create table public.clinical_slot_doctors (
 slot_id uuid primary key references public.vetnow_slots(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 doctor_user_id uuid not null references auth.users(id),
 assigned_by uuid not null references auth.users(id),
 assigned_at timestamptz not null default now()
);
create index clinical_slot_doctors_by_clinic on public.clinical_slot_doctors(clinic_id,doctor_user_id);
alter table public.clinical_slot_doctors enable row level security;
revoke all on public.clinical_slot_doctors from public,anon,authenticated;
grant select on public.clinical_slot_doctors to authenticated;
create policy clinical_slot_doctors_staff_read
 on public.clinical_slot_doctors for select to authenticated
 using(health_private.health_account_usable() and health_private.can_operate(clinic_id,'schedule'));

create table public.clinical_doctor_leave (
 id uuid primary key default extensions.gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 doctor_user_id uuid not null references auth.users(id),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 private_note text,
 requested_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 check(ends_at>starts_at and ends_at<=starts_at+interval '30 days'),
 check(private_note is null or length(btrim(private_note)) between 2 and 300)
);
create index clinical_doctor_leave_active
 on public.clinical_doctor_leave(clinic_id,doctor_user_id,starts_at)
 where cancelled_at is null;
alter table public.clinical_doctor_leave enable row level security;
revoke all on public.clinical_doctor_leave from public,anon,authenticated;
grant select on public.clinical_doctor_leave to authenticated;
create policy clinical_doctor_leave_staff_read
 on public.clinical_doctor_leave for select to authenticated
 using(health_private.health_account_usable() and health_private.can_operate(clinic_id,'schedule'));

create table public.clinical_scheduling_audit (
 id bigint generated always as identity primary key,
 clinic_id uuid not null references public.clinics(id),
 slot_id uuid references public.vetnow_slots(id) on delete set null,
 doctor_user_id uuid not null references auth.users(id),
 leave_id uuid references public.clinical_doctor_leave(id) on delete set null,
 action text not null check(action in ('slot_assigned','leave_created','leave_cancelled')),
 actor_id uuid not null references auth.users(id),
 occurred_at timestamptz not null default now()
);
alter table public.clinical_scheduling_audit enable row level security;
revoke all on public.clinical_scheduling_audit from public,anon,authenticated;
grant select on public.clinical_scheduling_audit to authenticated;
create policy clinical_scheduling_staff_audit_read on public.clinical_scheduling_audit
 for select to authenticated using(
 health_private.health_account_usable() and health_private.can_operate(clinic_id,'schedule'));

-- All mutations are mediated, locked and re-authorized. A staff assignment
-- is clinic-local and must retain the 'veterinarian' role at request time.
create function public.assign_clinical_slot_doctor(p_clinic uuid,p_slot uuid,p_doctor uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare slot public.vetnow_slots%rowtype;
begin
 if not health_private.health_account_usable() or
    not health_private.can_operate(p_clinic,'schedule') then
  raise exception 'Currently authorized clinic scheduler required';
 end if;
 -- Serialize all doctor allocations and leave decisions for this clinic, even
 -- if a slot has not yet been linked to any doctor. Always acquire before row locks.
 perform pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended(p_clinic::text,41074));
 select * into slot from public.vetnow_slots
  where id=p_slot and clinic_id=p_clinic for update;
 if not found or slot.starts_at<=now() or slot.is_open is distinct from true
    then raise exception 'Open future clinic slot required'; end if;
 if not exists(select 1 from public.vetnow_staff s
   where s.clinic_id=p_clinic and s.user_id=p_doctor
     and s.professional_role='veterinarian') then
  raise exception 'Active assigned clinic veterinarian required';
 end if;
 if exists(select 1 from public.appointment_requests a
  where a.slot_id=p_slot and a.status in ('requested','confirmed')) then
  raise exception 'Cannot change doctor for already booked slot';
 end if;
 if exists(select 1 from public.clinical_doctor_leave l
  where l.clinic_id=p_clinic and l.doctor_user_id=p_doctor
   and l.cancelled_at is null
   and l.starts_at<slot.ends_at and l.ends_at>slot.starts_at) then
  raise exception 'Doctor is unavailable for this appointment slot';
 end if;
 insert into public.clinical_slot_doctors(slot_id,clinic_id,doctor_user_id,assigned_by)
 values(p_slot,p_clinic,p_doctor,(select auth.uid()))
 on conflict(slot_id) do update set
  doctor_user_id=excluded.doctor_user_id,assigned_by=excluded.assigned_by,assigned_at=now();
 insert into public.clinical_scheduling_audit(clinic_id,slot_id,doctor_user_id,action,actor_id)
 values(p_clinic,p_slot,p_doctor,'slot_assigned',(select auth.uid()));
 return true;
end $body$;
revoke all on function public.assign_clinical_slot_doctor(uuid,uuid,uuid) from public,anon;
grant execute on function public.assign_clinical_slot_doctor(uuid,uuid,uuid) to authenticated;

-- Uses the same clinic slot locks as reserve_slot() to prevent races between
-- an arriving booking and leave approval. Does not cancel or erase a booking.
create function public.record_clinical_doctor_leave(
 p_clinic uuid,p_doctor uuid,p_start timestamptz,p_end timestamptz,p_note text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare leave_id uuid;
begin
 if not health_private.health_account_usable() or
    not health_private.can_operate(p_clinic,'schedule') then
  raise exception 'Current verified clinic scheduler required';
 end if;
 if p_start is null or p_end is null or p_start<=now()
    or p_end<=p_start or p_end>p_start+interval '30 days'
    or (p_note is not null and length(btrim(p_note)) not between 2 and 300) then
  raise exception 'Valid future leave interval and private note required';
 end if;
 if not exists(select 1 from public.vetnow_staff s
  where s.clinic_id=p_clinic and s.user_id=p_doctor
    and s.professional_role='veterinarian') then
  raise exception 'Currently assigned clinic veterinarian required';
 end if;
 -- A vet may manage their own leave; clinic owners/admins may manage team leave.
 if (select auth.uid()) is distinct from p_doctor
   and not health_private.is_health_admin()
   and not exists(select 1 from public.vetnow_staff s
    where s.clinic_id=p_clinic and s.user_id=(select auth.uid())
      and s.professional_role in ('clinic_owner','clinic_administrator','legacy_staff')) then
  raise exception 'Only the doctor or authorized clinic manager may request leave';
 end if;
 -- One clinic-wide advisory lock prevents a new doctor allocation racing
 -- against leave approval before its assignment row becomes visible.
 perform pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended(p_clinic::text,41074));
 -- Doctor-specific advisory lock additionally prevents duplicate overlapping leave.
 perform pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended(p_clinic::text||':'||p_doctor::text,41073));
 if exists(select 1 from public.clinical_doctor_leave l
  where l.clinic_id=p_clinic and l.doctor_user_id=p_doctor
    and l.cancelled_at is null and l.starts_at<p_end and l.ends_at>p_start) then
  raise exception 'Overlapping doctor leave already exists';
 end if;
 perform 1 from public.vetnow_slots s
  join public.clinical_slot_doctors d on d.slot_id=s.id
  where d.clinic_id=p_clinic and d.doctor_user_id=p_doctor
    and s.starts_at<p_end and s.ends_at>p_start
  order by s.id for update of s;
 if exists(select 1 from public.appointment_requests a
  join public.clinical_slot_doctors d on d.slot_id=a.slot_id
  join public.vetnow_slots s on s.id=d.slot_id
  where d.clinic_id=p_clinic and d.doctor_user_id=p_doctor
    and s.starts_at<p_end and s.ends_at>p_start
    and a.status in ('requested','confirmed')) then
  raise exception 'Existing patient appointment must be reassigned before doctor leave';
 end if;
 insert into public.clinical_doctor_leave
  (clinic_id,doctor_user_id,starts_at,ends_at,private_note,requested_by)
 values(p_clinic,p_doctor,p_start,p_end,nullif(btrim(p_note),''),(select auth.uid()))
 returning id into leave_id;
 update public.vetnow_slots s set is_open=false
 from public.clinical_slot_doctors d
 where d.slot_id=s.id and d.clinic_id=p_clinic and d.doctor_user_id=p_doctor
  and s.starts_at<p_end and s.ends_at>p_start and s.is_open;
 insert into public.clinical_scheduling_audit(clinic_id,doctor_user_id,leave_id,action,actor_id)
 values(p_clinic,p_doctor,leave_id,'leave_created',(select auth.uid()));
 return leave_id;
end $body$;
revoke all on function public.record_clinical_doctor_leave(uuid,uuid,timestamptz,timestamptz,text)
 from public,anon;
grant execute on function public.record_clinical_doctor_leave(uuid,uuid,timestamptz,timestamptz,text)
 to authenticated;

-- Cancelling leave does not silently reopen disabled slots.
create function public.cancel_clinical_doctor_leave(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare entry public.clinical_doctor_leave%rowtype;
begin
 if not health_private.health_account_usable() then
  raise exception 'Usable signed-in account required'; end if;
 select * into entry from public.clinical_doctor_leave where id=p_id for update;
 if not found or entry.cancelled_at is not null then raise exception 'Active leave required';end if;
 if not health_private.can_operate(entry.clinic_id,'schedule') then
  raise exception 'Active clinic scheduling permission required'; end if;
 if (select auth.uid()) is distinct from entry.doctor_user_id
   and not health_private.is_health_admin()
   and not exists(select 1 from public.vetnow_staff s
    where s.clinic_id=entry.clinic_id and s.user_id=(select auth.uid())
      and s.professional_role in ('clinic_owner','clinic_administrator','legacy_staff')) then
  raise exception 'Only doctor or authorized clinic manager may cancel leave';
 end if;
 update public.clinical_doctor_leave
  set cancelled_at=now(),cancelled_by=(select auth.uid())
  where id=entry.id;
 insert into public.clinical_scheduling_audit
  (clinic_id,doctor_user_id,leave_id,action,actor_id)
 values(entry.clinic_id,entry.doctor_user_id,entry.id,'leave_cancelled',(select auth.uid()));
 return true;
end $body$;
revoke all on function public.cancel_clinical_doctor_leave(uuid) from public,anon;
grant execute on function public.cancel_clinical_doctor_leave(uuid) to authenticated;

comment on table public.clinical_slot_doctors is
 'Clinic-specific doctor assignment to actual VetNow slots. Mutation through secure, booked-slot-locked RPC only.';
comment on table public.clinical_doctor_leave is
 'Private doctor leave. Cannot displace existing booked appointments; opens no implicit slots on cancellation.';
