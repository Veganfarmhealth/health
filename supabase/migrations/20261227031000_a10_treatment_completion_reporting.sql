-- A-10: append-only completion event for registered, owner-consented animals.
-- Clinical outcome is not equivalent to recovery. No commission calculation here.
-- Legacy/ownerless rescue cases require a separate custody/consent workflow.
create table public.vfh_treatment_completions (
 id uuid primary key default extensions.gen_random_uuid(),
 appointment_id uuid not null unique references public.appointment_requests(id) on delete restrict,
 animal_id uuid not null references public.customer_animals(id) on delete restrict,
 clinic_id uuid not null references public.clinics(id),
 doctor_id uuid not null references auth.users(id),
 clinical_entry_id uuid not null unique references public.animal_clinical_timeline(id) on delete restrict,
 diagnosis text not null check(length(btrim(diagnosis)) between 5 and 1200),
 treatment_performed text not null check(length(btrim(treatment_performed)) between 10 and 2500),
 outcome text not null check(outcome in ('treatment_completed','fully_recovered','recovery_in_progress','follow_up_required','referred')),
 follow_up_at timestamptz,
 itemized_bill jsonb not null check(jsonb_typeof(itemized_bill)='array'),
 total_charge_paise bigint not null check(total_charge_paise between 0 and 1000000000),
 completed_at timestamptz not null default now()
);
create index vfh_treatment_completed_clinic_day on public.vfh_treatment_completions(clinic_id,completed_at desc);
create index vfh_treatment_completed_doctor_day on public.vfh_treatment_completions(doctor_id,completed_at desc);
alter table public.vfh_treatment_completions enable row level security;
revoke all on public.vfh_treatment_completions from public,anon,authenticated;
grant select on public.vfh_treatment_completions to authenticated;
create policy vfh_treatment_owner_or_authorized_clinician on public.vfh_treatment_completions
 for select to authenticated using(
  health_private.health_account_usable() and
  (exists(select 1 from public.customer_animals a
     where a.id=animal_id and a.user_id=(select auth.uid())) or
   ((select auth.uid())=doctor_id and public.vfh_vet_has_care_consent(animal_id,clinic_id)))
 );

-- This is the private per-animal clinical card status; it does not mutate the
-- separate VEGANFARM Movement Welfare production rescue website.
create table public.vfh_animal_treatment_status (
 animal_id uuid primary key references public.customer_animals(id) on delete restrict,
 latest_completion_id uuid not null references public.vfh_treatment_completions(id) on delete restrict,
 outcome text not null check(outcome in ('treatment_completed','fully_recovered','recovery_in_progress','follow_up_required','referred')),
 updated_at timestamptz not null
);
alter table public.vfh_animal_treatment_status enable row level security;
revoke all on public.vfh_animal_treatment_status from public,anon,authenticated;
grant select on public.vfh_animal_treatment_status to authenticated;
create policy vfh_treatment_card_private on public.vfh_animal_treatment_status
 for select to authenticated using(
  health_private.health_account_usable() and
  (health_private.is_health_admin() or exists(select 1 from public.customer_animals a
   where a.id=animal_id and a.user_id=(select auth.uid()))) );

-- Durable, deduplicated notifications + handoff contract. Dispatch is separate:
-- inserting an outbox event is NOT proof of external notification delivery.
create table public.vfh_treatment_event_outbox (
 treatment_id uuid primary key references public.vfh_treatment_completions(id) on delete restrict,
 event_kind text not null default 'treatment.completed.v1'
  check(event_kind='treatment.completed.v1'),
 created_at timestamptz not null default now(),
 delivered_at timestamptz,
 delivery_attempts integer not null default 0 check(delivery_attempts>=0)
);
alter table public.vfh_treatment_event_outbox enable row level security;
revoke all on public.vfh_treatment_event_outbox from public,anon,authenticated;
grant select on public.vfh_treatment_event_outbox to authenticated;
create policy vfh_treatment_admin_outbox on public.vfh_treatment_event_outbox
 for select to authenticated using(health_private.health_account_usable() and health_private.is_health_admin());

create function public.complete_vfh_clinical_treatment(
 p_appointment uuid,p_diagnosis text,p_treatment text,p_outcome text,
 p_follow_up timestamptz,p_items jsonb)
returns uuid language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype; old public.vfh_treatment_completions%rowtype;
 item jsonb; amount bigint; total bigint:=0; encounter uuid; result uuid;
begin
 if not health_private.health_account_usable() then
  raise exception 'Current authenticated veterinarian required';
 end if;
 if p_appointment is null or
  p_diagnosis is null or length(btrim(p_diagnosis)) not between 5 and 1200 or
  p_treatment is null or length(btrim(p_treatment)) not between 10 and 2500 or
  p_outcome is null or p_outcome not in
   ('treatment_completed','fully_recovered','recovery_in_progress','follow_up_required','referred') or
  p_items is null or pg_catalog.jsonb_typeof(p_items)<>'array' or
  pg_catalog.jsonb_array_length(p_items) not between 1 and 25 or
  (p_follow_up is not null and p_follow_up<=now()) or
  (p_outcome='follow_up_required' and p_follow_up is null) then
  raise exception 'Complete valid clinician-authored treatment and itemized bill required';
 end if;
 for item in select value from pg_catalog.jsonb_array_elements(p_items)
 loop
  if pg_catalog.jsonb_typeof(item)<>'object' or
    (item->>'label') is null or length(btrim(item->>'label')) not between 2 and 120 or
    (item->>'amount_paise') is null or
    (item->>'amount_paise') !~ '^[0-9]{1,10}$' then
   raise exception 'Invalid treatment bill line item';
  end if;
  amount:=(item->>'amount_paise')::bigint;
  if amount>100000000 then raise exception 'Treatment item exceeds permitted limit'; end if;
  total:=total+amount;
 end loop;
 if total>1000000000 then raise exception 'Treatment total exceeds permitted limit';end if;
 -- Single appointment lock serializes concurrent submissions. No client-supplied
 -- doctor ID, clinic ID, animal ID, completion timestamp, or total is trusted.
 select * into a from public.appointment_requests where id=p_appointment for update;
 if not found then raise exception 'Appointment unavailable';end if;
 select * into old from public.vfh_treatment_completions
  where appointment_id=a.id;
 if found then
  if old.doctor_id=(select auth.uid()) then return old.id;end if;
  raise exception 'Treatment already completed by another veterinarian';
 end if;
 if a.status<>'confirmed' or a.animal_id is null or a.rescue_case
  or a.requested_at>now() or a.requested_at<now()-interval '30 days' then
  raise exception 'Checked-in, due, registered-animal appointment required';
 end if;
 if not exists(select 1 from public.reception_checkins c where c.appointment_id=a.id) or
  not health_private.vfh_is_appointment_doctor(a.id,a.clinic_id,a.animal_id) then
  raise exception 'Assigned verified doctor, reception check-in and current owner consent required';
 end if;
 insert into public.animal_clinical_timeline
  (animal_id,clinic_id,author_vet_id,encounter_kind,clinical_note,follow_up_at)
 values(a.animal_id,a.clinic_id,(select auth.uid()),'treatment',
  btrim(p_diagnosis)||' — '||btrim(p_treatment),p_follow_up)
 returning id into encounter;
 insert into public.vfh_treatment_completions
  (appointment_id,animal_id,clinic_id,doctor_id,clinical_entry_id,
   diagnosis,treatment_performed,outcome,follow_up_at,itemized_bill,total_charge_paise)
 values(a.id,a.animal_id,a.clinic_id,(select auth.uid()),encounter,
  btrim(p_diagnosis),btrim(p_treatment),p_outcome,p_follow_up,p_items,total)
 returning id into result;
 update public.appointment_requests set status='completed',
  status_note='Completed by verified treating veterinarian' where id=a.id;
 insert into public.vfh_animal_treatment_status
  (animal_id,latest_completion_id,outcome,updated_at)
 values(a.animal_id,result,p_outcome,now())
 on conflict(animal_id) do update set
  latest_completion_id=excluded.latest_completion_id,
  outcome=excluded.outcome,updated_at=excluded.updated_at
 where public.vfh_animal_treatment_status.updated_at<=excluded.updated_at;
 insert into public.vfh_treatment_event_outbox(treatment_id) values(result);
 return result;
end $body$;
revoke all on function public.complete_vfh_clinical_treatment(uuid,text,text,text,timestamptz,jsonb) from public,anon;
grant execute on function public.complete_vfh_clinical_treatment(uuid,text,text,text,timestamptz,jsonb) to authenticated;

create function public.vfh_national_treatment_summary(p_day date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare day date:=coalesce(p_day,(now() at time zone 'Asia/Kolkata')::date);
 result jsonb;
begin
 if not health_private.health_account_usable() or not health_private.is_health_admin() then
  raise exception 'Current Veganfarm administrator required';
 end if;
 select pg_catalog.jsonb_build_object(
  'report_date_ist',day,
  'daily_completed',count(*) filter(where (t.completed_at at time zone 'Asia/Kolkata')::date=day),
  'total_completed',count(*),
  'daily_treatment_value_paise',coalesce(sum(t.total_charge_paise)
   filter(where (t.completed_at at time zone 'Asia/Kolkata')::date=day),0),
  'daily_fully_recovered',count(*) filter(where t.outcome='fully_recovered'
   and (t.completed_at at time zone 'Asia/Kolkata')::date=day)
 ) into result from public.vfh_treatment_completions t;
 return result||pg_catalog.jsonb_build_object('by_state',coalesce((
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'state',s.state,'completed',s.n,'treatment_value_paise',s.value_paise))
  from (select c.state,count(*) as n,sum(t.total_charge_paise) as value_paise
   from public.vfh_treatment_completions t join public.clinics c on c.id=t.clinic_id
   where (t.completed_at at time zone 'Asia/Kolkata')::date=day
   group by c.state order by c.state) s
 ),'[]'::jsonb));
end $body$;
revoke all on function public.vfh_national_treatment_summary(date) from public,anon;
grant execute on function public.vfh_national_treatment_summary(date) to authenticated;
comment on table public.vfh_treatment_event_outbox is
 'Private, one-event-per-completion durable clinical handoff. Developer B calculates commission separately; welfare transfers and external notification delivery are not implied.';


-- Administrator reporting deliberately excludes private diagnoses, treatment notes
-- and prescriptions. Administrative audit/finance viewers get event metadata only.
create function public.vfh_admin_treatment_feed(p_limit integer default 35)
returns table(treatment_id uuid,appointment_id uuid,clinic_id uuid,doctor_id uuid,
 outcome text,total_charge_paise bigint,completed_at timestamptz,clinic_name text,
 city text,state text)
language sql stable security definer set search_path='' as $body$
 select t.id,t.appointment_id,t.clinic_id,t.doctor_id,t.outcome,
  t.total_charge_paise,t.completed_at,c.name,c.city,c.state
 from public.vfh_treatment_completions t
 join public.clinics c on c.id=t.clinic_id
 where health_private.health_account_usable() and health_private.is_health_admin()
 order by t.completed_at desc,t.id
 limit least(greatest(coalesce(p_limit,35),1),100);
$body$;
revoke all on function public.vfh_admin_treatment_feed(integer) from public,anon;
grant execute on function public.vfh_admin_treatment_feed(integer) to authenticated;

create function public.vfh_national_treatment_breakdown(p_day date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare selected_day date:=coalesce(p_day,(now() at time zone 'Asia/Kolkata')::date);
 city_breakdown jsonb; clinic_breakdown jsonb; doctor_breakdown jsonb;
begin
 if not health_private.health_account_usable() or not health_private.is_health_admin() then
  raise exception 'Current Veganfarm administrator required';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('state',x.state,'city',x.city,
  'completed',x.completed,'charge_paise',x.charge_paise)),'[]'::jsonb)
 into city_breakdown from (
  select c.state,c.city,count(*) as completed,sum(t.total_charge_paise) as charge_paise
  from public.vfh_treatment_completions t join public.clinics c on c.id=t.clinic_id
  where (t.completed_at at time zone 'Asia/Kolkata')::date=selected_day
  group by c.state,c.city order by completed desc,c.state,c.city limit 100
 ) x;
 select coalesce(jsonb_agg(jsonb_build_object('clinic_id',x.clinic_id,'clinic',x.name,
  'city',x.city,'state',x.state,'completed',x.completed,'charge_paise',x.charge_paise)),'[]'::jsonb)
 into clinic_breakdown from (
  select c.id as clinic_id,c.name,c.city,c.state,count(*) as completed,sum(t.total_charge_paise) as charge_paise
  from public.vfh_treatment_completions t join public.clinics c on c.id=t.clinic_id
  where (t.completed_at at time zone 'Asia/Kolkata')::date=selected_day
  group by c.id,c.name,c.city,c.state order by completed desc,c.id limit 100
 ) x;
 select coalesce(jsonb_agg(jsonb_build_object('doctor_id',x.doctor_id,'completed',
  x.completed,'charge_paise',x.charge_paise)),'[]'::jsonb)
 into doctor_breakdown from (
  select t.doctor_id,count(*) as completed,sum(t.total_charge_paise) as charge_paise
  from public.vfh_treatment_completions t
  where (t.completed_at at time zone 'Asia/Kolkata')::date=selected_day
  group by t.doctor_id order by completed desc,t.doctor_id limit 100
 ) x;
 return jsonb_build_object('report_date_ist',selected_day,'by_city',city_breakdown,
  'by_clinic',clinic_breakdown,'by_doctor',doctor_breakdown,
  'disclaimer','Doctor-declared treatment charges, not collected payments or commission.');
end $body$;
revoke all on function public.vfh_national_treatment_breakdown(date) from public,anon;
grant execute on function public.vfh_national_treatment_breakdown(date) to authenticated;

comment on function public.vfh_admin_treatment_feed(integer) is
 'Narrow administrator treatment event feed without private patient diagnosis or medical notes.';
