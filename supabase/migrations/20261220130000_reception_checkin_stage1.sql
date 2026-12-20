-- Feature 11, Stage 1A: strictly clinic-scoped in-person reception check-in.
-- Only an already-confirmed, near-term appointment can be checked in.
-- No patient identifiers are embedded in a public QR token or shown to anon.
create table public.reception_checkins (
 appointment_id uuid primary key references public.appointment_requests(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 checked_in_at timestamptz not null default now(),
 checked_in_by uuid references auth.users(id) on delete set null,
 source text not null default 'reception' check (source = 'reception')
);
create index reception_checkins_clinic_time on public.reception_checkins(clinic_id,checked_in_at desc);
alter table public.reception_checkins enable row level security;
revoke all on public.reception_checkins from public,anon,authenticated;
grant select on public.reception_checkins to authenticated;
create policy reception_checkin_read on public.reception_checkins for select to authenticated
using(
 health_private.can_operate(clinic_id,'appointment')
 or exists (
  select 1 from public.appointment_requests a
  where a.id=appointment_id and a.user_id=(select auth.uid())
 )
);

-- The entire check-in action is one transaction with the appointment locked.
-- All record mutations happen inside the narrowly permissioned RPC.
create function public.reception_check_in(p_appointment_id uuid,p_clinic_id uuid)
returns boolean
language plpgsql security definer set search_path='' as $$
declare
 a public.appointment_requests%rowtype;
 inserted_count integer;
begin
 if auth.uid() is null or p_appointment_id is null or p_clinic_id is null then
  raise exception 'Authentication and valid appointment required';
 end if;
 if not health_private.can_operate(p_clinic_id,'appointment') then
  raise exception 'Clinic reception permission required';
 end if;
 select * into a from public.appointment_requests
  where id=p_appointment_id and clinic_id=p_clinic_id for update;
 if not found then return false; end if;
 if a.status <> 'confirmed' then
  raise exception 'Only confirmed appointments can be checked in';
 end if;
 if a.requested_at > now()+interval '6 hours'
    or a.requested_at < now()-interval '24 hours' then
  raise exception 'Appointment outside check-in window';
 end if;
 insert into public.reception_checkins(appointment_id,clinic_id,checked_in_by)
 values(a.id,a.clinic_id,auth.uid())
 on conflict (appointment_id) do nothing;
 get diagnostics inserted_count = row_count;
 if inserted_count=1 then
  insert into public.appointment_events(
    appointment_id,clinic_id,actor,event_kind,old_status,new_status,details
  ) values(a.id,a.clinic_id,auth.uid(),'checked_in',a.status,a.status,'Reception check-in');
 end if;
 return true;
end $$;
revoke all on function public.reception_check_in(uuid,uuid) from public,anon;
grant execute on function public.reception_check_in(uuid,uuid) to authenticated;
