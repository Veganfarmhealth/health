-- 20261220061133 clinic_directory
begin;
create table public.admin_users (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
create schema health_private; grant usage on schema health_private to authenticated; create function health_private.is_health_admin() returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from public.admin_users where user_id = auth.uid()) $$;
revoke all on function health_private.is_health_admin() from public;
grant execute on function health_private.is_health_admin() to authenticated;
create table public.clinics (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 200),
 doctor_details text not null default '',
 address text not null, city text not null, state text not null,
 pin_code text not null check(pin_code ~ '^[0-9]{6}$'),
 phone text not null, whatsapp text,
 latitude double precision not null check(latitude between -90 and 90),
 longitude double precision not null check(longitude between -180 and 180),
 consultation_fee_paise integer not null check(consultation_fee_paise >= 0),
 services text[] not null default '{}', species text[] not null default '{}',
 opening_hours text not null default '', description text not null default '',
 published boolean not null default false,
 created_at timestamptz not null default now()
);
alter table public.clinics enable row level security;
revoke all on public.clinics from anon, authenticated;
grant select on public.clinics to anon, authenticated;
grant insert, update, delete on public.clinics to authenticated;
create policy public_published_clinics on public.clinics for select to anon, authenticated using (published);
create policy admin_read_clinics on public.clinics for select to authenticated using (health_private.is_health_admin());
create policy admin_insert_clinics on public.clinics for insert to authenticated with check (health_private.is_health_admin());
create policy admin_update_clinics on public.clinics for update to authenticated using (health_private.is_health_admin()) with check (health_private.is_health_admin());
create policy admin_delete_clinics on public.clinics for delete to authenticated using (health_private.is_health_admin());
create index clinics_city_idx on public.clinics(city) where published;
create index clinics_pin_idx on public.clinics(pin_code) where published;
commit;


-- 20261220061141 verified_owner_admin
create function health_private.assign_owner_admin() returns trigger language plpgsql security definer set search_path = '' as $$ begin if lower(new.email) = 'qa-owner@example.invalid' and new.email_confirmed_at is not null then insert into public.admin_users(user_id) values(new.id) on conflict do nothing; else delete from public.admin_users where user_id=new.id; end if; return new; end; $$; revoke all on function health_private.assign_owner_admin() from public, anon, authenticated; create trigger health_owner_verified after insert or update of email,email_confirmed_at on auth.users for each row execute function health_private.assign_owner_admin(); insert into public.admin_users(user_id) select id from auth.users where lower(email)='qa-owner@example.invalid' and email_confirmed_at is not null on conflict do nothing;

-- 20261220061145 customer_profiles_and_animals
create table public.customer_profiles(user_id uuid primary key references auth.users(id) on delete cascade, full_name text, phone text, city text, created_at timestamptz not null default now()); create table public.customer_animals(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade default auth.uid(), name text not null, species text not null, notes text, created_at timestamptz not null default now()); alter table public.customer_profiles enable row level security; alter table public.customer_animals enable row level security; revoke all on public.customer_profiles,public.customer_animals from anon; grant select,insert,update,delete on public.customer_profiles,public.customer_animals to authenticated; create policy own_profile on public.customer_profiles for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id); create policy own_animals on public.customer_animals for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

-- 20261220061150 appointment_requests
create table public.appointment_requests(id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id), clinic_id uuid not null references public.clinics(id), animal_name text not null, reason text not null, requested_at timestamptz not null, created_at timestamptz not null default now()); alter table public.appointment_requests enable row level security; revoke all on public.appointment_requests from anon,authenticated; grant select,insert on public.appointment_requests to authenticated; create policy appointment_read on public.appointment_requests for select to authenticated using (user_id=(select auth.uid()) or (select health_private.is_health_admin())); create policy appointment_request on public.appointment_requests for insert to authenticated with check (user_id=(select auth.uid()) and requested_at>now() and exists(select 1 from public.clinics c where c.id=clinic_id and c.published));

-- 20261220061155 appointment_text_validation
alter table public.appointment_requests add constraint appointment_animal_name_length check (char_length(btrim(animal_name)) between 1 and 120), add constraint appointment_reason_length check (char_length(btrim(reason)) between 1 and 1000);

-- 20261220061200 appointment_customer_cancellation
alter table public.appointment_requests add column status text not null default 'requested' check (status in ('requested','cancelled'));
alter policy appointment_request on public.appointment_requests with check (user_id = (select auth.uid()) and requested_at > now() and status = 'requested' and exists (select 1 from public.clinics c where c.id = appointment_requests.clinic_id and c.published));
create function public.cancel_own_appointment(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$ begin update public.appointment_requests set status='cancelled' where id=p_id and user_id=auth.uid() and status='requested' and requested_at>now(); return found; end; $$;
revoke all on function public.cancel_own_appointment(uuid) from public, anon;
grant execute on function public.cancel_own_appointment(uuid) to authenticated;

-- 20261220061205 symptom_history
create table public.symptom_history (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 species text not null check (species in ('Dog','Cat','Bird','Cow','Other')),
 symptoms text not null check (char_length(btrim(symptoms)) between 1 and 2000),
 urgent boolean not null,
 duration text not null check (duration in ('unknown','today','longer'))
);
alter table public.symptom_history enable row level security;
revoke all on public.symptom_history from public, anon, authenticated;
grant select, insert, delete on public.symptom_history to authenticated;
create index symptom_history_owner_created on public.symptom_history(user_id, created_at desc);
create policy symptom_history_read on public.symptom_history for select to authenticated using ((select auth.uid()) = user_id);
create policy symptom_history_insert on public.symptom_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy symptom_history_delete on public.symptom_history for delete to authenticated using ((select auth.uid()) = user_id);

-- 20261220061209 clinic_verification_admin
alter table public.clinics add column listing_type text not null default 'clinic' check(listing_type in ('clinic','hospital','doctor')), add column doctor_name text not null default '', add column registration_number text not null default '', add column qualifications text not null default '', add column specialization text not null default '', add column experience_years integer check(experience_years between 0 and 80), add column verification_status text not null default 'pending' check(verification_status in ('pending','approved','rejected','suspended')), add column active boolean not null default true, add column doctor_photo text, add column clinic_photos text[] not null default '{}', add constraint approved_publication check(not published or (active and verification_status='approved' and length(trim(registration_number))>0 and length(trim(doctor_name))>0));
create function public.check_health_admin() returns boolean language sql stable security invoker set search_path='' as $$ select health_private.is_health_admin() $$;
revoke all on function public.check_health_admin() from public,anon; grant execute on function public.check_health_admin() to authenticated;
create table public.clinic_audit(id bigint generated always as identity primary key, clinic_id uuid not null, actor uuid, action text not null, changed_at timestamptz not null default now(), old_record jsonb,new_record jsonb);
alter table public.clinic_audit enable row level security; revoke all on public.clinic_audit from anon,authenticated; grant select on public.clinic_audit to authenticated; create policy admin_audit_read on public.clinic_audit for select to authenticated using ((select health_private.is_health_admin()));
create function health_private.audit_clinic() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.clinic_audit(clinic_id,actor,action,old_record,new_record) values(coalesce(new.id,old.id),auth.uid(),tg_op,case when tg_op<>'INSERT' then to_jsonb(old) end,case when tg_op<>'DELETE' then to_jsonb(new) end); return coalesce(new,old); end $$;
revoke all on function health_private.audit_clinic() from public,anon,authenticated;
create trigger clinic_audit_changes after insert or update or delete on public.clinics for each row execute function health_private.audit_clinic();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('clinic-media','clinic-media',false,5242880,array['image/jpeg','image/png','image/webp']),('clinic-verification','clinic-verification',false,10485760,array['application/pdf','image/jpeg','image/png']);
create policy clinic_files_admin_select on storage.objects for select to authenticated using(bucket_id in ('clinic-media','clinic-verification') and (select health_private.is_health_admin()));
create policy clinic_files_admin_insert on storage.objects for insert to authenticated with check(bucket_id in ('clinic-media','clinic-verification') and (select health_private.is_health_admin()));
create policy clinic_files_admin_delete on storage.objects for delete to authenticated using(bucket_id in ('clinic-media','clinic-verification') and (select health_private.is_health_admin()));
create policy clinic_media_approved_read on storage.objects for select to anon,authenticated using(bucket_id='clinic-media' and exists(select 1 from public.clinics c where c.published and c.active and c.verification_status='approved' and (c.doctor_photo=storage.objects.name or storage.objects.name=any(c.clinic_photos))));


-- 20261220061214 trust_passport
alter table public.clinics add column registration_authority text not null default '', add column identity_checked_at timestamptz, add column registration_checked_at timestamptz, add column qualifications_checked_at timestamptz, add column clinic_checked_at timestamptz;
alter table public.clinics add constraint trust_passport_publication check(not published or (identity_checked_at is not null and registration_checked_at is not null and qualifications_checked_at is not null and clinic_checked_at is not null and length(trim(registration_authority))>0));
create function health_private.reset_changed_checks() returns trigger language plpgsql set search_path='' as $$ begin
if new.doctor_name is distinct from old.doctor_name or new.doctor_photo is distinct from old.doctor_photo then new.identity_checked_at=null; end if;
if row(new.registration_number,new.registration_authority) is distinct from row(old.registration_number,old.registration_authority) then new.registration_checked_at=null; end if;
if new.qualifications is distinct from old.qualifications then new.qualifications_checked_at=null; end if;
if row(new.name,new.address,new.city,new.state,new.pin_code,new.latitude,new.longitude) is distinct from row(old.name,old.address,old.city,old.state,old.pin_code,old.latitude,old.longitude) then new.clinic_checked_at=null; end if;
if new.identity_checked_at is null or new.registration_checked_at is null or new.qualifications_checked_at is null or new.clinic_checked_at is null then new.published=false; if new.verification_status='approved' then new.verification_status='pending'; end if; end if;
return new; end $$;
create trigger reset_changed_checks before update on public.clinics for each row execute function health_private.reset_changed_checks();
create table public.trust_notes(id uuid primary key default gen_random_uuid(),clinic_id uuid not null references public.clinics(id) on delete cascade,actor uuid not null default auth.uid(),note text not null check(length(trim(note)) between 1 and 4000),created_at timestamptz not null default now());
alter table public.trust_notes enable row level security; revoke all on public.trust_notes from anon,authenticated; grant select,insert on public.trust_notes to authenticated;
create policy trust_notes_read on public.trust_notes for select to authenticated using((select health_private.is_health_admin()));
create policy trust_notes_insert on public.trust_notes for insert to authenticated with check((select health_private.is_health_admin()) and actor=(select auth.uid()));
create table public.clinic_reports(id uuid primary key default gen_random_uuid(),clinic_id uuid not null references public.clinics(id) on delete cascade,reporter uuid not null default auth.uid(),details text not null check(length(trim(details)) between 10 and 2000),status text not null default 'open' check(status in ('open','reviewed')),created_at timestamptz not null default now());
alter table public.clinic_reports enable row level security; revoke all on public.clinic_reports from anon,authenticated; grant insert(clinic_id,details) on public.clinic_reports to authenticated; grant select,update(status) on public.clinic_reports to authenticated;
create policy report_submit on public.clinic_reports for insert to authenticated with check(reporter=(select auth.uid()) and status='open' and exists(select 1 from public.clinics c where c.id=clinic_id and c.published));
create policy report_admin_read on public.clinic_reports for select to authenticated using((select health_private.is_health_admin()));
create policy report_admin_update on public.clinic_reports for update to authenticated using((select health_private.is_health_admin())) with check((select health_private.is_health_admin()));
alter policy public_published_clinics on public.clinics using(published and active and verification_status='approved' and identity_checked_at is not null and registration_checked_at is not null and qualifications_checked_at is not null and clinic_checked_at is not null);


-- 20261220061220 advanced_public_search
create view public.public_clinics with (security_invoker=true) as select id,name,doctor_details,address,city,state,pin_code,phone,whatsapp,latitude,longitude,consultation_fee_paise,services,species,opening_hours,description,published,listing_type,doctor_name,registration_number,qualifications,specialization,experience_years,verification_status,active,doctor_photo,clinic_photos,registration_authority,identity_checked_at,registration_checked_at,qualifications_checked_at,clinic_checked_at from public.clinics where published and active and verification_status='approved' and identity_checked_at is not null and registration_checked_at is not null and qualifications_checked_at is not null and clinic_checked_at is not null;
revoke all on public.public_clinics from public,anon,authenticated; grant select on public.public_clinics to anon,authenticated;
revoke select on public.clinics from anon; grant select(id,name,doctor_details,address,city,state,pin_code,phone,whatsapp,latitude,longitude,consultation_fee_paise,services,species,opening_hours,description,published,listing_type,doctor_name,registration_number,qualifications,specialization,experience_years,verification_status,active,doctor_photo,clinic_photos,registration_authority,identity_checked_at,registration_checked_at,qualifications_checked_at,clinic_checked_at) on public.clinics to anon;
create index clinics_public_geo on public.clinics(latitude,longitude) where published and active;
create index clinics_public_fee on public.clinics(consultation_fee_paise,id) where published and active;
create index clinics_public_name on public.clinics(doctor_name,id) where published and active;


-- 20261220061225 vetnow_slots
create table public.vetnow_staff(clinic_id uuid references public.clinics(id) on delete cascade,user_id uuid references auth.users(id) on delete cascade,primary key(clinic_id,user_id));
alter table public.vetnow_staff enable row level security;
revoke all on public.vetnow_staff from anon,authenticated;
grant select,insert,delete on public.vetnow_staff to authenticated;
create policy staff_read on public.vetnow_staff for select to authenticated using(user_id=(select auth.uid()) or (select health_private.is_health_admin()));
create policy staff_add on public.vetnow_staff for insert to authenticated with check((select health_private.is_health_admin()));
create policy staff_remove on public.vetnow_staff for delete to authenticated using((select health_private.is_health_admin()));
create function health_private.can_schedule(p_clinic uuid) returns boolean language sql stable security invoker set search_path='' as $$ select auth.uid() is not null and (health_private.is_health_admin() or exists(select 1 from public.vetnow_staff s where s.clinic_id=p_clinic and s.user_id=auth.uid())) $$;
revoke all on function health_private.can_schedule(uuid) from public,anon; grant execute on function health_private.can_schedule(uuid) to authenticated;
create table public.vetnow_slots(id uuid primary key default gen_random_uuid(),clinic_id uuid not null references public.clinics(id),starts_at timestamptz not null,ends_at timestamptz not null,capacity integer not null check(capacity between 1 and 30),is_open boolean not null default true,updated_at timestamptz not null default now(),check(ends_at>starts_at and ends_at<=starts_at+interval '4 hours'),unique(clinic_id,starts_at));
alter table public.vetnow_slots enable row level security; revoke all on public.vetnow_slots from anon,authenticated; grant select,insert,update(is_open,capacity) on public.vetnow_slots to authenticated;
create policy slots_staff_read on public.vetnow_slots for select to authenticated using(health_private.can_schedule(clinic_id));
create policy slots_staff_insert on public.vetnow_slots for insert to authenticated with check(health_private.can_schedule(clinic_id) and starts_at>now());
create policy slots_staff_update on public.vetnow_slots for update to authenticated using(health_private.can_schedule(clinic_id)) with check(health_private.can_schedule(clinic_id));
alter table public.appointment_requests add column slot_id uuid references public.vetnow_slots(id);
alter table public.appointment_requests drop constraint appointment_requests_status_check,add constraint appointment_requests_status_check check(status in ('requested','confirmed','cancelled','completed'));
create unique index vetnow_customer_slot_unique on public.appointment_requests(user_id,slot_id) where status in ('requested','confirmed');
create index vetnow_slot_reservations on public.appointment_requests(slot_id,status);
create index vetnow_clinic_time on public.vetnow_slots(clinic_id,starts_at);
create table public.vetnow_audit(id bigint generated always as identity primary key,clinic_id uuid not null,actor uuid,action text not null,changed_at timestamptz not null default now(),before_record jsonb,after_record jsonb);
alter table public.vetnow_audit enable row level security; revoke all on public.vetnow_audit from anon,authenticated; grant select on public.vetnow_audit to authenticated;
create policy schedule_audit_read on public.vetnow_audit for select to authenticated using(health_private.can_schedule(clinic_id));
create function health_private.slot_change() returns trigger language plpgsql security definer set search_path='' as $$ begin if tg_op='UPDATE' and new.capacity<(select count(*) from public.appointment_requests a where a.slot_id=old.id and a.status in ('requested','confirmed')) then raise exception 'Capacity below existing reservations'; end if; new.updated_at=now(); insert into public.vetnow_audit(clinic_id,actor,action,before_record,after_record) values(new.clinic_id,auth.uid(),tg_op,case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));return new;end $$;
revoke all on function health_private.slot_change() from public,anon,authenticated;
create trigger vetnow_slot_change before insert or update on public.vetnow_slots for each row execute function health_private.slot_change();
create function health_private.reserve_slot() returns trigger language plpgsql security definer set search_path='' as $$ declare s public.vetnow_slots%rowtype; n integer; begin if new.slot_id is null then raise exception 'Select an actual appointment slot'; end if; if auth.uid() is null or new.user_id<>auth.uid() or new.status<>'requested' then raise exception 'Invalid booking'; end if; select * into s from public.vetnow_slots where id=new.slot_id for update; if not found or not s.is_open or s.starts_at<=now() or s.clinic_id<>new.clinic_id or not exists(select 1 from public.public_clinics c where c.id=s.clinic_id) then raise exception 'Slot unavailable';end if; select count(*) into n from public.appointment_requests where slot_id=s.id and status in ('requested','confirmed');if n>=s.capacity then raise exception 'Slot full';end if;new.requested_at=s.starts_at;return new;end $$;
revoke all on function health_private.reserve_slot() from public,anon,authenticated;
create trigger vetnow_reserve before insert on public.appointment_requests for each row execute function health_private.reserve_slot();
create policy appointment_staff_read on public.appointment_requests for select to authenticated using(health_private.can_schedule(clinic_id));
grant update(status) on public.appointment_requests to authenticated;
create policy appointment_staff_status on public.appointment_requests for update to authenticated using(health_private.can_schedule(clinic_id)) with check(health_private.can_schedule(clinic_id));
create function health_private.appointment_transition() returns trigger language plpgsql set search_path='' as $$ begin if new.status=old.status then return new;end if;if not ((old.status='requested' and new.status in ('confirmed','cancelled')) or (old.status='confirmed' and new.status in ('completed','cancelled'))) then raise exception 'Invalid appointment status transition';end if;return new;end $$;
create trigger vetnow_appointment_transition before update on public.appointment_requests for each row execute function health_private.appointment_transition();
create view public.vetnow_available as select s.id,s.clinic_id,s.starts_at,s.ends_at,s.updated_at from public.vetnow_slots s join public.public_clinics c on c.id=s.clinic_id where s.is_open and s.starts_at>now() and (select count(*) from public.appointment_requests a where a.slot_id=s.id and a.status in ('requested','confirmed'))<s.capacity;
revoke all on public.vetnow_available from public,anon,authenticated;grant select on public.vetnow_available to anon,authenticated;


-- 20261220061231 vetnow_completion
create extension if not exists btree_gist with schema extensions;
alter table public.vetnow_slots add constraint vetnow_no_overlap exclude using gist (clinic_id with =, tstzrange(starts_at,ends_at,'[)') with &&);
create or replace view public.vetnow_available with (security_barrier=true) as select s.id,s.clinic_id,s.starts_at,s.ends_at,s.updated_at from public.vetnow_slots s join public.public_clinics c on c.id=s.clinic_id where s.is_open and s.starts_at>now() and (select count(*) from public.appointment_requests a where a.slot_id=s.id and a.status in ('requested','confirmed'))<s.capacity;
create view public.vetnow_directory with (security_barrier=true) as select c.*, a.next_slot,a.today_slot,a.tomorrow_slot,a.last_updated from public.public_clinics c left join lateral (select min(starts_at) as next_slot,min(starts_at) filter(where (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date) as today_slot,min(starts_at) filter(where (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date+1) as tomorrow_slot,max(updated_at) as last_updated from public.vetnow_available v where v.clinic_id=c.id) a on true;
revoke all on public.vetnow_directory from public,anon,authenticated; grant select on public.vetnow_directory to anon,authenticated;
create or replace function health_private.appointment_transition() returns trigger language plpgsql set search_path='' as $$ begin if new.status=old.status then return new;end if;if not ((old.status='requested' and new.status in ('confirmed','cancelled')) or (old.status='confirmed' and new.status in ('completed','cancelled'))) then raise exception 'Invalid appointment status transition';end if;if new.status='completed' and old.requested_at>now() then raise exception 'Cannot complete a future appointment';end if;return new;end $$;


-- 20261220061236 vetnow_capacity_dates
create view public.vetnow_staff_capacity with (security_invoker=true) as select s.id,s.clinic_id,s.starts_at,s.ends_at,s.capacity,s.is_open,count(a.id) filter(where a.status='requested') as requested_count,count(a.id) filter(where a.status='confirmed') as confirmed_count,greatest(0,s.capacity-count(a.id) filter(where a.status in ('requested','confirmed'))) as remaining from public.vetnow_slots s left join public.appointment_requests a on a.slot_id=s.id group by s.id;
revoke all on public.vetnow_staff_capacity from public,anon,authenticated;
grant select on public.vetnow_staff_capacity to authenticated;
create or replace view public.vetnow_directory with (security_barrier=true) as select c.*, a.next_slot,a.today_slot,a.tomorrow_slot,a.last_updated,a.available_dates from public.public_clinics c left join lateral (select min(starts_at) as next_slot,min(starts_at) filter(where (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date) as today_slot,min(starts_at) filter(where (starts_at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date+1) as tomorrow_slot,max(updated_at) as last_updated,array_agg(distinct (starts_at at time zone 'Asia/Kolkata')::date) as available_dates from public.vetnow_available v where v.clinic_id=c.id) a on true;

-- 20261220061241 smart_capabilities
create table public.clinic_capabilities(clinic_id uuid not null references public.clinics(id) on delete cascade, capability text not null check(capability ~ '^(species:(dog|cat|cow|buffalo|goat|bird|horse|other)|consultation|emergency|xray|ultrasound|laboratory|surgery|hospitalization|overnight|intensive|vaccination|dental|home_visit|large_animal|transport|hours|emergency_contact)$'), claim text not null check(claim in ('declared','unavailable','unspecified')), reviewed_at timestamptz, reviewed_by uuid references auth.users(id), notes text not null default '', evidence_path text, primary key(clinic_id,capability));
alter table public.clinic_capabilities enable row level security;
revoke all on public.clinic_capabilities from public,anon,authenticated;
grant select,insert,update,delete on public.clinic_capabilities to authenticated;
create policy capability_admin on public.clinic_capabilities for all to authenticated using((select health_private.is_health_admin())) with check((select health_private.is_health_admin()));
create table public.capability_audit(id bigint generated always as identity primary key,clinic_id uuid not null,actor uuid,changed_at timestamptz not null default now(),action text not null,before_record jsonb,after_record jsonb);
alter table public.capability_audit enable row level security;
revoke all on public.capability_audit from public,anon,authenticated;
grant select on public.capability_audit to authenticated;
create policy capability_audit_admin on public.capability_audit for select to authenticated using((select health_private.is_health_admin()));
create function health_private.capability_review() returns trigger language plpgsql security definer set search_path='' as $$ begin if tg_op<>'DELETE' then if tg_op='INSERT' or new.claim is distinct from old.claim or new.evidence_path is distinct from old.evidence_path then new.reviewed_at=null;new.reviewed_by=null;elsif new.reviewed_at is distinct from old.reviewed_at then if new.reviewed_at is not null and new.claim='declared' then new.reviewed_at=now();new.reviewed_by=auth.uid();else new.reviewed_at=null;new.reviewed_by=null;end if;else new.reviewed_by=old.reviewed_by;end if;end if;insert into public.capability_audit(clinic_id,actor,action,before_record,after_record) values(coalesce(new.clinic_id,old.clinic_id),auth.uid(),tg_op,case when tg_op<>'INSERT' then to_jsonb(old) end,case when tg_op<>'DELETE' then to_jsonb(new) end);return coalesce(new,old);end $$;
revoke all on function health_private.capability_review() from public,anon,authenticated;
create trigger capability_review before insert or update or delete on public.clinic_capabilities for each row execute function health_private.capability_review();
create view public.public_capabilities with (security_barrier=true) as select a.clinic_id,a.capability,case when a.claim='declared' and a.reviewed_at is not null and a.reviewed_by is not null then 'verified' else a.claim end as status from public.clinic_capabilities a join public.public_clinics c on c.id=a.clinic_id;
revoke all on public.public_capabilities from public,anon,authenticated;grant select on public.public_capabilities to anon,authenticated;
create view public.smart_directory with (security_barrier=true) as select c.*,coalesce(a.capabilities,'{}'::jsonb) as capabilities from public.vetnow_directory c left join lateral (select jsonb_object_agg(capability,status) as capabilities from public.public_capabilities p where p.clinic_id=c.id) a on true;
revoke all on public.smart_directory from public,anon,authenticated;grant select on public.smart_directory to anon,authenticated;

-- 20261220061246 street_animal_rescue_mode
-- Feature 07: separately reviewed street-animal rescue support.
create table public.rescue_support (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  street_acceptance boolean,
  government_hospital boolean,
  charitable_hospital boolean,
  ngo_hospital boolean,
  free_consultation boolean,
  subsidized_treatment boolean,
  street_hospitalization boolean,
  animal_transport boolean,
  rescue_helpline boolean,
  rescuer_fee_paise integer check (rescuer_fee_paise >= 0),
  concession_terms text not null default '' check (length(concession_terms) <= 1200),
  public_helpline text not null default '' check (length(public_helpline) <= 40),
  private_notes text not null default '' check (length(private_notes) <= 4000),
  evidence_path text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint rescue_review_pair check ((reviewed_at is null) = (reviewed_by is null))
);
alter table public.rescue_support enable row level security;
revoke all on public.rescue_support from public, anon, authenticated;
grant select, insert, update, delete on public.rescue_support to authenticated;
create policy rescue_support_admin on public.rescue_support for all to authenticated
  using ((select health_private.is_health_admin()))
  with check ((select health_private.is_health_admin()));

create table public.rescue_support_audit (
  id bigint generated always as identity primary key,
  clinic_id uuid not null,
  actor uuid,
  action text not null,
  changed_at timestamptz not null default now(),
  before_record jsonb,
  after_record jsonb
);
alter table public.rescue_support_audit enable row level security;
revoke all on public.rescue_support_audit from public, anon, authenticated;
grant select on public.rescue_support_audit to authenticated;
create policy rescue_support_audit_admin on public.rescue_support_audit for select to authenticated
  using ((select health_private.is_health_admin()));

create function health_private.rescue_support_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    if (new.street_acceptance, new.government_hospital, new.charitable_hospital,
        new.ngo_hospital, new.free_consultation, new.subsidized_treatment,
        new.street_hospitalization, new.animal_transport, new.rescue_helpline,
        new.rescuer_fee_paise, new.concession_terms, new.public_helpline, new.evidence_path)
       is distinct from
       (old.street_acceptance, old.government_hospital, old.charitable_hospital,
        old.ngo_hospital, old.free_consultation, old.subsidized_treatment,
        old.street_hospitalization, old.animal_transport, old.rescue_helpline,
        old.rescuer_fee_paise, old.concession_terms, old.public_helpline, old.evidence_path) then
      new.reviewed_at := null;
      new.reviewed_by := null;
    elsif new.reviewed_at is distinct from old.reviewed_at then
      if new.reviewed_at is not null then
        new.reviewed_at := now();
        new.reviewed_by := auth.uid();
      else
        new.reviewed_by := null;
      end if;
    else
      new.reviewed_by := old.reviewed_by;
    end if;
    new.updated_at := now();
  end if;
  insert into public.rescue_support_audit(clinic_id,actor,action,before_record,after_record)
  values(coalesce(new.clinic_id,old.clinic_id),auth.uid(),tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new,old);
end $$;
revoke all on function health_private.rescue_support_review() from public,anon,authenticated;
create trigger rescue_support_review
before insert or update or delete on public.rescue_support
for each row execute function health_private.rescue_support_review();

-- Publish only reviewed rescue claims, and only for clinics eligible under Trust Passport.
create view public.public_rescue_support with (security_barrier=true) as
select s.clinic_id, s.street_acceptance, s.government_hospital,
  s.charitable_hospital, s.ngo_hospital, s.free_consultation,
  s.subsidized_treatment, s.street_hospitalization, s.animal_transport,
  s.rescue_helpline, s.rescuer_fee_paise, s.concession_terms,
  s.public_helpline, s.reviewed_at
from public.rescue_support s
join public.public_clinics c on c.id=s.clinic_id
where s.reviewed_at is not null and s.reviewed_by is not null;
revoke all on public.public_rescue_support from public, anon, authenticated;
grant select on public.public_rescue_support to anon,authenticated;

-- Extend existing Smart Match / VetNow directory rather than creating independent listings.
create view public.rescue_directory with (security_barrier=true) as
select c.*, r.street_acceptance as rescue_street_acceptance,
  r.government_hospital as rescue_government_hospital,
  r.charitable_hospital as rescue_charitable_hospital,
  r.ngo_hospital as rescue_ngo_hospital,
  r.free_consultation as rescue_free_consultation,
  r.subsidized_treatment as rescue_subsidized_treatment,
  r.street_hospitalization as rescue_street_hospitalization,
  r.animal_transport as rescue_animal_transport,
  r.rescue_helpline as rescue_helpline,
  r.rescuer_fee_paise as rescue_fee_paise,
  r.concession_terms as rescue_terms,
  r.public_helpline as rescue_public_helpline,
  r.reviewed_at as rescue_reviewed_at
from public.smart_directory c
left join public.public_rescue_support r on r.clinic_id=c.id;
revoke all on public.rescue_directory from public, anon, authenticated;
grant select on public.rescue_directory to anon, authenticated;

-- Rescued animals are not automatically added to a customer's permanent pet profile.
alter table public.appointment_requests
  add column rescue_case boolean not null default false,
  add column rescue_species text;
alter table public.appointment_requests
  add constraint rescue_appointment_species_check check (
    (not rescue_case and rescue_species is null)
    or (rescue_case and rescue_species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other'))
  );


-- 20261220061252 rescue_public_rls_hardening
-- Feature 07 security hardening: public read model, with private claims kept admin-only.
-- Avoid SECURITY DEFINER public rescue views by copying only reviewed, public-safe columns.
create table public.rescue_public_claims (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  street_acceptance boolean,
  government_hospital boolean,
  charitable_hospital boolean,
  ngo_hospital boolean,
  free_consultation boolean,
  subsidized_treatment boolean,
  street_hospitalization boolean,
  animal_transport boolean,
  rescue_helpline boolean,
  rescuer_fee_paise integer,
  concession_terms text not null default '',
  public_helpline text not null default '',
  reviewed_at timestamptz not null
);
alter table public.rescue_public_claims enable row level security;
revoke all on public.rescue_public_claims from public,anon,authenticated;
grant select on public.rescue_public_claims to anon, authenticated;
create policy public_read_reviewed_rescue_claims on public.rescue_public_claims
for select to anon,authenticated using (
  exists(select 1 from public.public_clinics c where c.id=clinic_id)
);

-- The private trigger is called only by database changes, never directly from the Data API.
create function health_private.publish_reviewed_rescue_support() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   delete from public.rescue_public_claims where clinic_id=old.clinic_id;
 elsif new.reviewed_at is not null and new.reviewed_by is not null then
   insert into public.rescue_public_claims(
    clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
    free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
    rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at
   ) values (
    new.clinic_id,new.street_acceptance,new.government_hospital,new.charitable_hospital,
    new.ngo_hospital,new.free_consultation,new.subsidized_treatment,new.street_hospitalization,
    new.animal_transport,new.rescue_helpline,new.rescuer_fee_paise,new.concession_terms,
    new.public_helpline,new.reviewed_at
   )
   on conflict(clinic_id) do update set
    street_acceptance=excluded.street_acceptance,
    government_hospital=excluded.government_hospital,
    charitable_hospital=excluded.charitable_hospital,
    ngo_hospital=excluded.ngo_hospital,
    free_consultation=excluded.free_consultation,
    subsidized_treatment=excluded.subsidized_treatment,
    street_hospitalization=excluded.street_hospitalization,
    animal_transport=excluded.animal_transport,
    rescue_helpline=excluded.rescue_helpline,
    rescuer_fee_paise=excluded.rescuer_fee_paise,
    concession_terms=excluded.concession_terms,
    public_helpline=excluded.public_helpline,
    reviewed_at=excluded.reviewed_at;
 else
   delete from public.rescue_public_claims where clinic_id=new.clinic_id;
 end if;
 return null;
end $$;
revoke all on function health_private.publish_reviewed_rescue_support() from public,anon,authenticated;
create trigger publish_reviewed_rescue_support
after insert or update or delete on public.rescue_support
for each row execute function health_private.publish_reviewed_rescue_support();

-- Include existing independently reviewed claims, without altering original records.
insert into public.rescue_public_claims
 (clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
 free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
 rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at)
select clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
 free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
 rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at
from public.rescue_support
where reviewed_at is not null and reviewed_by is not null
on conflict (clinic_id) do nothing;

-- Identical public column contract; now only invoker permissions and an RLS-protected read model.
create or replace view public.public_rescue_support
with (security_barrier=true,security_invoker=true) as
select s.clinic_id,s.street_acceptance,s.government_hospital,
 s.charitable_hospital,s.ngo_hospital,s.free_consultation,
 s.subsidized_treatment,s.street_hospitalization,s.animal_transport,
 s.rescue_helpline,s.rescuer_fee_paise,s.concession_terms,
 s.public_helpline,s.reviewed_at
from public.rescue_public_claims s
join public.public_clinics c on c.id=s.clinic_id;
alter view public.rescue_directory set (security_invoker=true);


-- 20261220061257 transparent_treatment_pricing
-- Feature 08: transparent, reviewed indicative treatment prices. No price records are seeded.
create table public.pricing_entries(
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 service_code text not null check(service_code ~ '^[a-z][a-z0-9_]{1,49}$'),
 service_name text not null check(length(btrim(service_name)) between 3 and 120),
 species text[] not null default '{}'::text[],
 price_type text not null check(price_type in ('fixed','range','from','free','quote')),
 price_min_paise integer,
 price_max_paise integer,
 rescuer_min_paise integer,
 rescuer_max_paise integer,
 inclusions text not null default '' check(length(inclusions)<=1200),
 exclusions text not null default '' check(length(exclusions)<=1200),
 concession_terms text not null default '' check(length(concession_terms)<=1200),
 private_notes text not null default '' check(length(private_notes)<=4000),
 evidence_path text,
 is_active boolean not null default true,
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint pricing_amounts_valid check(
  (price_type='quote' and price_min_paise is null and price_max_paise is null)
  or (price_type='free' and price_min_paise=0 and price_max_paise=0)
  or (price_type in ('fixed','from') and price_min_paise between 0 and 100000000 and price_max_paise is null)
  or (price_type='range' and price_min_paise between 0 and 100000000 and price_max_paise between price_min_paise and 100000000)
 ),
 constraint pricing_rescue_valid check(
  ((rescuer_min_paise is null) = (rescuer_max_paise is null))
  and (rescuer_min_paise is null or (rescuer_min_paise between 0 and 100000000 and rescuer_max_paise between rescuer_min_paise and 100000000))
 ),
 constraint pricing_review_pair check((reviewed_at is null)=(reviewed_by is null)),
 constraint pricing_species_known check(species <@ array['Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other']::text[])
);
create index pricing_clinic_review_idx on public.pricing_entries(clinic_id,reviewed_at) where is_active;
create index pricing_service_idx on public.pricing_entries(service_code,clinic_id);
alter table public.pricing_entries enable row level security;
revoke all on public.pricing_entries from public,anon,authenticated;
grant select,insert,update,delete on public.pricing_entries to authenticated;
create policy pricing_staff_select on public.pricing_entries for select to authenticated
 using(health_private.can_schedule(clinic_id));
create policy pricing_staff_insert on public.pricing_entries for insert to authenticated
 with check(health_private.can_schedule(clinic_id));
create policy pricing_staff_update on public.pricing_entries for update to authenticated
 using(health_private.can_schedule(clinic_id)) with check(health_private.can_schedule(clinic_id));
create policy pricing_admin_delete on public.pricing_entries for delete to authenticated
 using((select health_private.is_health_admin()));

create table public.pricing_audit(
 id bigint generated always as identity primary key, clinic_id uuid not null,
 entry_id uuid, actor uuid, action text not null, changed_at timestamptz not null default now(),
 before_record jsonb, after_record jsonb
);
alter table public.pricing_audit enable row level security;
revoke all on public.pricing_audit from public,anon,authenticated;
grant select on public.pricing_audit to authenticated;
create policy pricing_audit_admin on public.pricing_audit for select to authenticated
 using((select health_private.is_health_admin()));

-- Only approved, non-sensitive fields are copied to a publicly readable RLS-protected table.
create table public.pricing_public(
 id uuid primary key,
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 service_code text not null, service_name text not null, species text[] not null,
 price_type text not null, price_min_paise integer,price_max_paise integer,
 rescuer_min_paise integer,rescuer_max_paise integer,
 inclusions text not null,exclusions text not null,concession_terms text not null,
 reviewed_at timestamptz not null, updated_at timestamptz not null
);
create index pricing_public_search_idx on public.pricing_public(service_code,clinic_id);
alter table public.pricing_public enable row level security;
revoke all on public.pricing_public from public,anon,authenticated;
grant select on public.pricing_public to anon,authenticated;
create policy pricing_public_eligible on public.pricing_public for select to anon,authenticated
 using(exists(select 1 from public.public_clinics c where c.id=clinic_id));

create function health_private.pricing_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.reviewed_at:=null;new.reviewed_by:=null;new.updated_at:=now();
 elsif tg_op='UPDATE' then
   if new.clinic_id is distinct from old.clinic_id then
      raise exception 'Cannot transfer a pricing record to another clinic';
   end if;
   if (new.service_code,new.service_name,new.species,new.price_type,new.price_min_paise,
       new.price_max_paise,new.rescuer_min_paise,new.rescuer_max_paise,new.inclusions,
       new.exclusions,new.concession_terms,new.evidence_path,new.is_active) is distinct from
      (old.service_code,old.service_name,old.species,old.price_type,old.price_min_paise,
       old.price_max_paise,old.rescuer_min_paise,old.rescuer_max_paise,old.inclusions,
       old.exclusions,old.concession_terms,old.evidence_path,old.is_active) then
       new.reviewed_at:=null;new.reviewed_by:=null;
   elsif new.reviewed_at is distinct from old.reviewed_at then
       if not health_private.is_health_admin() then raise exception 'Administrator review required';end if;
       if new.reviewed_at is not null then
         if not new.is_active then raise exception 'Disabled prices cannot be approved';end if;
         new.reviewed_at:=now();new.reviewed_by:=auth.uid();
       else new.reviewed_by:=null;end if;
   else new.reviewed_at:=old.reviewed_at;new.reviewed_by:=old.reviewed_by;
   end if;
   new.updated_at:=now();
 end if;
 insert into public.pricing_audit(clinic_id,entry_id,actor,action,before_record,after_record)
 values(coalesce(new.clinic_id,old.clinic_id),coalesce(new.id,old.id),auth.uid(),tg_op,
   case when tg_op<>'INSERT' then to_jsonb(old) end,
   case when tg_op<>'DELETE' then to_jsonb(new) end);
 return coalesce(new,old);
end $$;
revoke all on function health_private.pricing_review() from public,anon,authenticated;
create trigger pricing_review_before before insert or update or delete on public.pricing_entries
 for each row execute function health_private.pricing_review();

create function health_private.pricing_publish() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  delete from public.pricing_public where id=old.id;
 elsif new.is_active and new.reviewed_at is not null and new.reviewed_by is not null then
  insert into public.pricing_public(id,clinic_id,service_code,service_name,species,
    price_type,price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,
    inclusions,exclusions,concession_terms,reviewed_at,updated_at)
  values(new.id,new.clinic_id,new.service_code,new.service_name,new.species,
    new.price_type,new.price_min_paise,new.price_max_paise,new.rescuer_min_paise,new.rescuer_max_paise,
    new.inclusions,new.exclusions,new.concession_terms,new.reviewed_at,new.updated_at)
  on conflict(id) do update set
   clinic_id=excluded.clinic_id,service_code=excluded.service_code,
   service_name=excluded.service_name,species=excluded.species,
   price_type=excluded.price_type,price_min_paise=excluded.price_min_paise,
   price_max_paise=excluded.price_max_paise,rescuer_min_paise=excluded.rescuer_min_paise,
   rescuer_max_paise=excluded.rescuer_max_paise,inclusions=excluded.inclusions,
   exclusions=excluded.exclusions,concession_terms=excluded.concession_terms,
   reviewed_at=excluded.reviewed_at,updated_at=excluded.updated_at;
 else delete from public.pricing_public where id=new.id;
 end if;
 return null;
end $$;
revoke all on function health_private.pricing_publish() from public,anon,authenticated;
create trigger pricing_publish_after after insert or update or delete on public.pricing_entries
 for each row execute function health_private.pricing_publish();

create view public.public_treatment_pricing with (security_invoker=true,security_barrier=true) as
select p.id,p.clinic_id,p.service_code,p.service_name,p.species,p.price_type,
 p.price_min_paise,p.price_max_paise,p.rescuer_min_paise,p.rescuer_max_paise,
 p.inclusions,p.exclusions,p.concession_terms,p.reviewed_at,p.updated_at
from public.pricing_public p join public.public_clinics c on c.id=p.clinic_id;
revoke all on public.public_treatment_pricing from public,anon,authenticated;
grant select on public.public_treatment_pricing to anon,authenticated;

create table public.pricing_reports(
 id uuid primary key default gen_random_uuid(),
 pricing_id uuid not null references public.pricing_entries(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 reporter uuid not null default auth.uid() references auth.users(id),
 details text not null check(length(btrim(details)) between 10 and 2000),
 status text not null default 'pending' check(status in ('pending','reviewed','resolved')),
 created_at timestamptz not null default now()
);
alter table public.pricing_reports enable row level security;
revoke all on public.pricing_reports from public,anon,authenticated;
grant select,insert,update(status) on public.pricing_reports to authenticated;
create policy price_reports_customer_insert on public.pricing_reports for insert to authenticated
 with check(reporter=(select auth.uid()) and status='pending' and exists(
   select 1 from public.public_treatment_pricing p where p.id=pricing_id and p.clinic_id=pricing_reports.clinic_id
 ));
create policy price_reports_customer_read on public.pricing_reports for select to authenticated
 using(reporter=(select auth.uid()) or (select health_private.is_health_admin()));
create policy price_reports_admin_update on public.pricing_reports for update to authenticated
 using((select health_private.is_health_admin())) with check((select health_private.is_health_admin()));


-- 20261220061302 pricing_private_fields_hardening
-- Feature 08 hardening: protect administrator-only notes and evidence even from assigned clinic staff.
-- Existing pricing entries are preserved; legacy sensitive columns are not granted to Data API users.
create table public.pricing_private_reviews (
 entry_id uuid primary key references public.pricing_entries(id) on delete cascade,
 private_notes text not null default '' check(length(private_notes)<=4000),
 evidence_path text,
 updated_at timestamptz not null default now()
);
alter table public.pricing_private_reviews enable row level security;
revoke all on public.pricing_private_reviews from public,anon,authenticated;
grant select,insert,update,delete on public.pricing_private_reviews to authenticated;
create policy pricing_private_admin on public.pricing_private_reviews for all to authenticated
 using((select health_private.is_health_admin()))
 with check((select health_private.is_health_admin()));

-- Deny blanket column access to private notes, evidence paths and reviewer identity.
revoke all on public.pricing_entries from authenticated;
grant select (id,clinic_id,service_code,service_name,species,price_type,
 price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,
 exclusions,concession_terms,is_active,reviewed_at,updated_at,created_at)
on public.pricing_entries to authenticated;
grant insert (id,clinic_id,service_code,service_name,species,price_type,
 price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,
 exclusions,concession_terms,is_active)
on public.pricing_entries to authenticated;
grant update (service_code,service_name,species,price_type,price_min_paise,
 price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,exclusions,
 concession_terms,is_active,reviewed_at)
on public.pricing_entries to authenticated;
grant delete on public.pricing_entries to authenticated;

-- Evidence changes invalidate any previous public price approval.
create function health_private.pricing_private_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.updated_at:=now();
 elsif tg_op='UPDATE' then
   new.updated_at:=now();
 end if;
 return new;
end $$;
revoke all on function health_private.pricing_private_change() from public,anon,authenticated;
create trigger pricing_private_timestamp before insert or update on public.pricing_private_reviews
 for each row execute function health_private.pricing_private_change();

create function health_private.pricing_evidence_revoke() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 target:=coalesce(new.entry_id,old.entry_id);
 if tg_op='DELETE' or tg_op='INSERT' or
   (new.evidence_path is distinct from old.evidence_path) then
   update public.pricing_entries set reviewed_at=null where id=target and reviewed_at is not null;
 end if;
 return null;
end $$;
revoke all on function health_private.pricing_evidence_revoke() from public,anon,authenticated;
create trigger pricing_evidence_invalidate after insert or update or delete on public.pricing_private_reviews
 for each row execute function health_private.pricing_evidence_revoke();


-- 20261220061307 smart_appointment_lifecycle
-- Feature 09 Smart Appointment Booking: safe status transitions, atomic rescheduling, and event timeline.
-- Preserve existing VetNow reservation lock and public cancellation RPC.
alter table public.appointment_requests drop constraint appointment_requests_status_check;
alter table public.appointment_requests add constraint appointment_requests_status_check check(
 status in ('requested','confirmed','cancelled','completed','rejected','no_show')
);
alter table public.appointment_requests add column if not exists updated_at timestamptz not null default now();
alter table public.appointment_requests add column if not exists status_note text not null default '' check(length(status_note)<=500);
alter table public.appointment_requests add column if not exists reschedule_target_slot_id uuid references public.vetnow_slots(id);
alter table public.appointment_requests add column if not exists reschedule_requested_by uuid references auth.users(id);
alter table public.appointment_requests add column if not exists reschedule_requested_at timestamptz;
alter table public.appointment_requests add constraint appointment_reschedule_fields_check
check ((reschedule_target_slot_id is null and reschedule_requested_by is null and reschedule_requested_at is null)
 or (reschedule_target_slot_id is not null and reschedule_requested_by is not null and reschedule_requested_at is not null));
create unique index if not exists appointment_one_active_customer_slot on public.appointment_requests(user_id,slot_id)
 where status in ('requested','confirmed');
create index if not exists appointment_reschedule_target on public.appointment_requests(reschedule_target_slot_id)
 where reschedule_target_slot_id is not null;

-- Assigned-clinic staff and owner read-only access to audit.
create table public.appointment_events(
 id bigint generated by default as identity primary key,
 appointment_id uuid not null references public.appointment_requests(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 actor uuid references auth.users(id),
 event_kind text not null check(length(event_kind) between 3 and 60),
 old_status text, new_status text,
 details text not null default '' check(length(details)<=500),
 occurred_at timestamptz not null default now()
);
create index appointment_events_lookup on public.appointment_events(appointment_id,occurred_at,id);
alter table public.appointment_events enable row level security;
revoke all on public.appointment_events from public,anon,authenticated;
grant select on public.appointment_events to authenticated;
create policy appointment_events_read on public.appointment_events for select to authenticated
using(exists(select 1 from public.appointment_requests a where a.id=appointment_id and
 (a.user_id=(select auth.uid()) or health_private.can_schedule(a.clinic_id))));

-- Replaces the prior transition check while preserving "completed" time validation.
create or replace function health_private.appointment_transition() returns trigger
language plpgsql set search_path='' as $$
begin
 if (new.id,new.user_id,new.clinic_id,new.slot_id,new.animal_name,new.reason,new.requested_at,
     new.rescue_case,new.rescue_species) is distinct from
    (old.id,old.user_id,old.clinic_id,old.slot_id,old.animal_name,old.reason,old.requested_at,
     old.rescue_case,old.rescue_species) then
     raise exception 'Protected appointment fields cannot be modified';
 end if;
 if new.status is distinct from old.status then
  if not ((old.status='requested' and new.status in ('confirmed','cancelled','rejected'))
   or (old.status='confirmed' and new.status in ('completed','cancelled','no_show'))) then
    raise exception 'Invalid appointment status transition';
  end if;
  if new.status in ('completed','no_show') and old.requested_at>now() then
    raise exception 'Cannot complete or mark no-show before appointment time';
  end if;
  if new.status='confirmed' and old.requested_at<=now() then
    raise exception 'Cannot confirm a past appointment';
  end if;
 end if;
 if new.reschedule_target_slot_id is distinct from old.reschedule_target_slot_id
    or new.reschedule_requested_by is distinct from old.reschedule_requested_by
    or new.reschedule_requested_at is distinct from old.reschedule_requested_at then
    raise exception 'Use the secure rescheduling workflow';
 end if;
 new.updated_at:=now();
 return new;
end $$;

-- Add a detailed event for insert and status transitions; avoid emitting symptom text or PII.
create function health_private.appointment_event_log() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,new_status)
  values(new.id,new.clinic_id,auth.uid(),'requested',new.status);
 elsif old.status is distinct from new.status then
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(new.id,new.clinic_id,auth.uid(),'status_changed',old.status,new.status,new.status_note);
 end if;
 return null;
end $$;
revoke all on function health_private.appointment_event_log() from public,anon,authenticated;
create trigger appointment_events_after after insert or update on public.appointment_requests
for each row execute function health_private.appointment_event_log();

-- Prevent direct or privileged update bypass of the narrowly defined status transitions.
-- Existing clinic staff previously changed status through UPDATE, but authenticated users have
-- INSERT and SELECT grants only; use the guarded RPC below for all status transitions.
create or replace function public.clinic_appointment_action(p_id uuid,p_status text,p_note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare old_row public.appointment_requests%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status not in ('confirmed','cancelled','rejected','completed','no_show') then
   raise exception 'Unsupported clinic status';
 end if;
 if length(btrim(coalesce(p_note,'')))>500 then raise exception 'Reason too long';end if;
 select * into old_row from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_schedule(old_row.clinic_id) then raise exception 'Clinic authorization required';end if;
 if old_row.reschedule_target_slot_id is not null then
   raise exception 'Resolve or reject rescheduling before changing appointment status';
 end if;
 update public.appointment_requests set status=p_status,status_note=left(btrim(coalesce(p_note,'')),500)
 where id=p_id;
 return true;
end $$;
revoke all on function public.clinic_appointment_action(uuid,text,text) from public,anon;
grant execute on function public.clinic_appointment_action(uuid,text,text) to authenticated;

-- Owner-initiated secure cancellation. The old public cancel_own_appointment remains available.
create or replace function public.cancel_own_appointment(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype;
begin
 if auth.uid() is null then return false;end if;
 select * into a from public.appointment_requests where id=p_id and user_id=auth.uid() for update;
 if not found or a.status not in ('requested','confirmed') or a.requested_at<=now() then return false;end if;
 update public.appointment_requests set status='cancelled',status_note='Cancelled by customer'
 where id=p_id;
 return true;
end $$;
revoke all on function public.cancel_own_appointment(uuid) from public,anon;
grant execute on function public.cancel_own_appointment(uuid) to authenticated;

-- Reschedule request keeps the existing slot locked while target is only a proposal.
create or replace function public.request_appointment_reschedule(p_id uuid,p_target_slot_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found or a.user_id<>auth.uid() then return false;end if;
 if a.status not in ('requested','confirmed') or a.requested_at<=now() then raise exception 'Only future active appointments can be rescheduled';end if;
 if a.reschedule_target_slot_id is not null then raise exception 'A reschedule request is already pending';end if;
 if a.slot_id=p_target_slot_id then raise exception 'Select a different appointment time';end if;
 select * into target from public.vetnow_slots where id=p_target_slot_id;
 if not found or target.clinic_id<>a.clinic_id or not target.is_open or target.starts_at<=now() then
  raise exception 'New slot unavailable';end if;
 update public.appointment_requests set reschedule_target_slot_id=p_target_slot_id,
 reschedule_requested_by=auth.uid(),reschedule_requested_at=now(),updated_at=now() where id=p_id;
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status)
 values(a.id,a.clinic_id,auth.uid(),'reschedule_requested',a.status,a.status);
 return true;
end $$;
revoke all on function public.request_appointment_reschedule(uuid,uuid) from public,anon;
grant execute on function public.request_appointment_reschedule(uuid,uuid) to authenticated;

-- Staff atomically accepts/rejects a proposed slot. Old reservation is kept
-- until the target passes its row lock + capacity check in the same transaction.
create or replace function public.review_appointment_reschedule(p_id uuid,p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype; n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_schedule(a.clinic_id) then raise exception 'Clinic authorization required';end if;
 if a.reschedule_target_slot_id is null then raise exception 'No reschedule pending';end if;
 if a.status not in ('requested','confirmed') then raise exception 'Appointment is no longer active';end if;
 if p_approve then
  select * into target from public.vetnow_slots where id=a.reschedule_target_slot_id for update;
  if not found or not target.is_open or target.starts_at<=now() or target.clinic_id<>a.clinic_id
     or not exists(select 1 from public.public_clinics c where c.id=a.clinic_id) then
    raise exception 'Target slot unavailable';end if;
  select count(*) into n from public.appointment_requests
   where slot_id=target.id and status in ('requested','confirmed');
  if n>=target.capacity then raise exception 'Target slot full';end if;
  -- A separately permissioned RPC writes the protected slot, not direct API updates.
  -- The protected-field trigger allows this only under a transaction-local reviewed flag.
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set slot_id=target.id,requested_at=target.starts_at,
   reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null,updated_at=now()
   where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 else
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set reschedule_target_slot_id=null,reschedule_requested_by=null,
   reschedule_requested_at=null,updated_at=now() where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 end if;
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
 values(a.id,a.clinic_id,auth.uid(),case when p_approve then 'reschedule_accepted' else 'reschedule_declined' end,
 a.status,a.status,case when p_approve then 'Slot changed after clinic review' else 'Original slot retained' end);
 return true;
end $$;
revoke all on function public.review_appointment_reschedule(uuid,boolean) from public,anon;
grant execute on function public.review_appointment_reschedule(uuid,boolean) to authenticated;

-- Owner may withdraw a proposal, retaining the original active reservation.
create or replace function public.withdraw_appointment_reschedule(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype;
begin
 if auth.uid() is null then return false;end if;
 select * into a from public.appointment_requests where id=p_id and user_id=auth.uid() for update;
 if not found or a.reschedule_target_slot_id is null then return false;end if;
 perform set_config('health_private.approved_reschedule',a.id::text,true);
 update public.appointment_requests set reschedule_target_slot_id=null,reschedule_requested_by=null,
 reschedule_requested_at=null,updated_at=now() where id=a.id;
 perform set_config('health_private.approved_reschedule','',true);
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status)
 values(a.id,a.clinic_id,auth.uid(),'reschedule_withdrawn',a.status,a.status);
 return true;
end $$;
revoke all on function public.withdraw_appointment_reschedule(uuid) from public,anon;
grant execute on function public.withdraw_appointment_reschedule(uuid) to authenticated;

-- Limit bypass to the authenticated SECURITY DEFINER RPC's transaction-scoped intent;
-- user-facing direct UPDATE remains forbidden at SQL grant level.
create or replace function health_private.appointment_transition() returns trigger
language plpgsql set search_path='' as $$
declare approved boolean;
begin
 approved = coalesce(current_setting('health_private.approved_reschedule',true),'')=old.id::text
  and current_user in ('postgres','supabase_admin','service_role');
 if (new.id,new.user_id,new.clinic_id,new.animal_name,new.reason,new.rescue_case,new.rescue_species) is distinct from
    (old.id,old.user_id,old.clinic_id,old.animal_name,old.reason,old.rescue_case,old.rescue_species)
  or (not approved and
    (new.slot_id,new.requested_at,new.reschedule_target_slot_id,new.reschedule_requested_by,new.reschedule_requested_at)
    is distinct from
    (old.slot_id,old.requested_at,old.reschedule_target_slot_id,old.reschedule_requested_by,old.reschedule_requested_at))
 then raise exception 'Protected appointment fields cannot be modified';end if;
 if new.status is distinct from old.status then
  if not ((old.status='requested' and new.status in ('confirmed','cancelled','rejected'))
   or (old.status='confirmed' and new.status in ('completed','cancelled','no_show'))) then
    raise exception 'Invalid appointment status transition';
  end if;
  if new.status in ('completed','no_show') and old.requested_at>now() then
   raise exception 'Cannot mark future appointment completed or no-show';
  end if;
  if new.status='confirmed' and old.requested_at<=now() then
   raise exception 'Cannot confirm a past appointment';
  end if;
 end if;
 new.updated_at:=now();return new;
end $$;

-- Never allow two active appointments for the same customer at the same slot.
-- This is in addition to VetNow's locking and capacity checks.
-- Existing reservations, if any, remain untouched.

-- Close one direct public RPC abuse path: event mutations are not API-exposed.
revoke all on public.appointment_events from anon,authenticated;
grant select on public.appointment_events to authenticated;


-- 20261220061312 appointment_reschedule_scoped_authorization
-- Feature 09: scoped trigger permission for customer proposal writes.
-- Requests still require owner verification, a future actual slot in the same clinic,
-- and the original reservation stays locked until independent clinic acceptance.
create or replace function public.request_appointment_reschedule(p_id uuid,p_target_slot_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found or a.user_id<>auth.uid() then return false;end if;
 if a.status not in ('requested','confirmed') or a.requested_at<=now() then raise exception 'Only future active appointments can be rescheduled';end if;
 if a.reschedule_target_slot_id is not null then raise exception 'A reschedule request is already pending';end if;
 if a.slot_id=p_target_slot_id then raise exception 'Select a different appointment time';end if;
 select * into target from public.vetnow_slots where id=p_target_slot_id;
 if not found or target.clinic_id<>a.clinic_id or not target.is_open or target.starts_at<=now() then
   raise exception 'New slot unavailable';end if;
 perform set_config('health_private.approved_reschedule',a.id::text,true);
 update public.appointment_requests set reschedule_target_slot_id=p_target_slot_id,
 reschedule_requested_by=auth.uid(),reschedule_requested_at=now(),updated_at=now() where id=p_id;
 perform set_config('health_private.approved_reschedule','',true);
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status)
 values(a.id,a.clinic_id,auth.uid(),'reschedule_requested',a.status,a.status);
 return true;
end $$;
revoke all on function public.request_appointment_reschedule(uuid,uuid) from public,anon;
grant execute on function public.request_appointment_reschedule(uuid,uuid) to authenticated;


-- 20261220061317 appointment_pending_reschedule_cancellation_cleanup
-- Feature 09: cancellation should not leave a stale pending reschedule proposal.
-- Preserve protected-field trigger, and continue enforcing customer ownership/staff clinic assignment.
create or replace function public.cancel_own_appointment(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype;
begin
 if auth.uid() is null then return false;end if;
 select * into a from public.appointment_requests where id=p_id and user_id=auth.uid() for update;
 if not found or a.status not in ('requested','confirmed') or a.requested_at<=now() then return false;end if;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status='cancelled',status_note='Cancelled by customer',
  reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null where id=p_id;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,auth.uid(),'reschedule_closed',a.status,'cancelled','Customer cancellation closed the pending proposal');
 end if;
 return true;
end $$;
revoke all on function public.cancel_own_appointment(uuid) from public,anon;
grant execute on function public.cancel_own_appointment(uuid) to authenticated;

create or replace function public.clinic_appointment_action(p_id uuid,p_status text,p_note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; closing boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status not in ('confirmed','cancelled','rejected','completed','no_show') then
   raise exception 'Unsupported clinic status';
 end if;
 if length(btrim(coalesce(p_note,'')))>500 then raise exception 'Reason too long';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_schedule(a.clinic_id) then raise exception 'Clinic authorization required';end if;
 closing := p_status in ('cancelled','rejected');
 if a.reschedule_target_slot_id is not null and not closing then
    raise exception 'Resolve rescheduling before confirming or completing the appointment';
 end if;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status=p_status,status_note=left(btrim(coalesce(p_note,'')),500),
 reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null where id=p_id;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,auth.uid(),'reschedule_closed',a.status,p_status,'Clinic decision closed the pending proposal');
 end if;
 return true;
end $$;
revoke all on function public.clinic_appointment_action(uuid,text,text) from public,anon;
grant execute on function public.clinic_appointment_action(uuid,text,text) to authenticated;


-- 20261220061324 appointment_creation_rescue_species_hardening
-- Feature 09 intake hardening: prevent client-supplied staff notes or fake pending reschedules.
-- Preserve original VetNow row-lock/capacity protection and published-clinic requirement.
create or replace function health_private.reserve_slot() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.vetnow_slots%rowtype; n integer;
begin
 if new.slot_id is null then raise exception 'Select an actual appointment slot';end if;
 if auth.uid() is null or new.user_id<>auth.uid() or new.status<>'requested' then
   raise exception 'Invalid booking';end if;
 if new.reschedule_target_slot_id is not null or new.reschedule_requested_by is not null
    or new.reschedule_requested_at is not null then
   raise exception 'Rescheduling is not allowed during appointment creation';
 end if;
 if coalesce(new.status_note,'')<>'' then
   raise exception 'Clinic status notes cannot be submitted by customers';
 end if;
 select * into s from public.vetnow_slots where id=new.slot_id for update;
 if not found or not s.is_open or s.starts_at<=now() or s.clinic_id<>new.clinic_id
   or not exists(select 1 from public.public_clinics c where c.id=s.clinic_id) then
   raise exception 'Slot unavailable';end if;
 select count(*) into n from public.appointment_requests
 where slot_id=s.id and status in ('requested','confirmed');
 if n>=s.capacity then raise exception 'Slot full';end if;
 new.requested_at:=s.starts_at;
 new.updated_at:=now();
 return new;
end $$;
revoke all on function health_private.reserve_slot() from public,anon,authenticated;

-- NULL in a rescue species must fail the constraint, not pass via SQL UNKNOWN.
alter table public.appointment_requests drop constraint rescue_appointment_species_check;
alter table public.appointment_requests add constraint rescue_appointment_species_check check(
 (rescue_case=false and rescue_species is null)
 or (rescue_case=true and rescue_species is not null
  and rescue_species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other'))
);


-- 20261220061329 professional_staff_roles
alter table public.vetnow_staff add column professional_role text not null default 'legacy_staff' check (professional_role in ('legacy_staff','clinic_owner','veterinarian','clinic_administrator','receptionist'));
revoke update on public.vetnow_staff from public,anon,authenticated;
grant update (professional_role) on public.vetnow_staff to authenticated;
create policy staff_role_admin_update on public.vetnow_staff for update to authenticated using ((select health_private.is_health_admin())) with check ((select health_private.is_health_admin()));
comment on column public.vetnow_staff.professional_role is 'Platform-admin assigned role; legacy_staff preserves existing permissions without assigning an elevated professional title. Existing scheduling permissions remain unchanged.';


-- 20261220061334 professional_role_scoped_operations
-- Feature 10 Stage 1B: permission scopes for existing clinic team assignments.
-- Admin and legacy staff behavior retained; no service-role client use.
create or replace function health_private.can_operate(p_clinic uuid,p_scope text)
returns boolean language sql stable security invoker set search_path='' as $scope$
 select auth.uid() is not null and p_clinic is not null
 and p_scope in ('appointment','clinical','schedule','pricing')
 and (health_private.is_health_admin() or exists(
 select 1 from public.vetnow_staff s where s.clinic_id=p_clinic and s.user_id=auth.uid()
 and (s.professional_role in ('legacy_staff','clinic_owner','clinic_administrator')
 or (s.professional_role='veterinarian' and p_scope in ('appointment','clinical','schedule'))
 or (s.professional_role='receptionist' and p_scope in ('appointment','schedule')))));
$scope$;
revoke all on function health_private.can_operate(uuid,text) from public,anon;
grant execute on function health_private.can_operate(uuid,text) to authenticated;

drop policy pricing_staff_select on public.pricing_entries;
create policy pricing_staff_select on public.pricing_entries for select to authenticated
 using(health_private.can_operate(clinic_id,'pricing'));
drop policy pricing_staff_insert on public.pricing_entries;
create policy pricing_staff_insert on public.pricing_entries for insert to authenticated
 with check(health_private.can_operate(clinic_id,'pricing'));
drop policy pricing_staff_update on public.pricing_entries;
create policy pricing_staff_update on public.pricing_entries for update to authenticated
 using(health_private.can_operate(clinic_id,'pricing'))
 with check(health_private.can_operate(clinic_id,'pricing'));

drop policy slots_staff_insert on public.vetnow_slots;
create policy slots_staff_insert on public.vetnow_slots for insert to authenticated
 with check(health_private.can_operate(clinic_id,'schedule') and starts_at>now());
drop policy slots_staff_update on public.vetnow_slots;
create policy slots_staff_update on public.vetnow_slots for update to authenticated
 using(health_private.can_operate(clinic_id,'schedule'))
 with check(health_private.can_operate(clinic_id,'schedule'));

-- Preserve existing SQL RPC logic, capacity and reschedule locks; change only authorization predicates.
CREATE OR REPLACE FUNCTION public.clinic_appointment_action(p_id uuid, p_status text, p_note text DEFAULT ''::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.appointment_requests%rowtype; closing boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status not in ('confirmed','cancelled','rejected','completed','no_show') then
   raise exception 'Unsupported clinic status';
 end if;
 if length(btrim(coalesce(p_note,'')))>500 then raise exception 'Reason too long';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_operate(a.clinic_id,'appointment') then raise exception 'Clinic appointment permission required';end if;
 if p_status in ('completed','no_show') and not health_private.can_operate(a.clinic_id,'clinical') then raise exception 'Clinical completion permission required';end if;
 closing := p_status in ('cancelled','rejected');
 if a.reschedule_target_slot_id is not null and not closing then
    raise exception 'Resolve rescheduling before confirming or completing the appointment';
 end if;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status=p_status,status_note=left(btrim(coalesce(p_note,'')),500),
 reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null where id=p_id;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,auth.uid(),'reschedule_closed',a.status,p_status,'Clinic decision closed the pending proposal');
 end if;
 return true;
end $function$;
CREATE OR REPLACE FUNCTION public.review_appointment_reschedule(p_id uuid, p_approve boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype; n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_operate(a.clinic_id,'appointment') then raise exception 'Clinic appointment permission required';end if;
 if a.reschedule_target_slot_id is null then raise exception 'No reschedule pending';end if;
 if a.status not in ('requested','confirmed') then raise exception 'Appointment is no longer active';end if;
 if p_approve then
  select * into target from public.vetnow_slots where id=a.reschedule_target_slot_id for update;
  if not found or not target.is_open or target.starts_at<=now() or target.clinic_id<>a.clinic_id
     or not exists(select 1 from public.public_clinics c where c.id=a.clinic_id) then
    raise exception 'Target slot unavailable';end if;
  select count(*) into n from public.appointment_requests
   where slot_id=target.id and status in ('requested','confirmed');
  if n>=target.capacity then raise exception 'Target slot full';end if;
  -- A separately permissioned RPC writes the protected slot, not direct API updates.
  -- The protected-field trigger allows this only under a transaction-local reviewed flag.
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set slot_id=target.id,requested_at=target.starts_at,
   reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null,updated_at=now()
   where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 else
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set reschedule_target_slot_id=null,reschedule_requested_by=null,
   reschedule_requested_at=null,updated_at=now() where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 end if;
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
 values(a.id,a.clinic_id,auth.uid(),case when p_approve then 'reschedule_accepted' else 'reschedule_declined' end,
 a.status,a.status,case when p_approve then 'Slot changed after clinic review' else 'Original slot retained' end);
 return true;
end $function$;
comment on function health_private.can_operate(uuid,text) is 'Per-clinic operation authorization. Legacy staff privileges retained; receptionist cannot complete visits or manage pricing.';

-- 20261220061339 professional_profile_submissions
create table public.professional_profile_submissions (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 submitted_by uuid not null default auth.uid() references auth.users(id),
 proposed_changes jsonb not null check (jsonb_typeof(proposed_changes)='object' and proposed_changes <> '{}'::jsonb and octet_length(proposed_changes::text)<=20000 and (proposed_changes - array['doctor_name','qualifications','registration_number','registration_authority','specialization','experience_years','address','phone','whatsapp','species','services','description','opening_hours','name','city','state','pin_code'])='{}'::jsonb),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 submitted_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 review_remarks text not null default '' check(length(review_remarks)<=2000),
 check ((status='pending' and reviewed_by is null and reviewed_at is null) or (status in ('approved','rejected') and reviewed_by is not null and reviewed_at is not null and reviewed_by<>submitted_by))
);
alter table public.professional_profile_submissions enable row level security;
revoke all on public.professional_profile_submissions from public,anon,authenticated;
grant select on public.professional_profile_submissions to authenticated;
grant insert(clinic_id,proposed_changes) on public.professional_profile_submissions to authenticated;
grant update(status,review_remarks) on public.professional_profile_submissions to authenticated;
create policy profile_submission_read on public.professional_profile_submissions for select to authenticated using ((select health_private.is_health_admin()) or exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_profile_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy profile_submission_create on public.professional_profile_submissions for insert to authenticated with check (submitted_by=(select auth.uid()) and status='pending' and exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_profile_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy profile_submission_review on public.professional_profile_submissions for update to authenticated using ((select health_private.is_health_admin()) and status='pending' and submitted_by<>(select auth.uid())) with check ((select health_private.is_health_admin()) and submitted_by<>(select auth.uid()) and status in ('approved','rejected'));
create function health_private.profile_submission_review_stamp() returns trigger language plpgsql set search_path='' as $$ begin
 if old.status<>'pending' or new.status not in ('approved','rejected') or not health_private.is_health_admin() or auth.uid() is null or auth.uid()=old.submitted_by then raise exception 'Independent platform administrator review required'; end if;
 new.reviewed_by:=auth.uid(); new.reviewed_at:=now(); return new;
end $$;
revoke all on function health_private.profile_submission_review_stamp() from public,anon,authenticated;
create trigger profile_submission_review_stamp before update on public.professional_profile_submissions for each row execute function health_private.profile_submission_review_stamp();
create index profile_submission_clinic_status on public.professional_profile_submissions(clinic_id,status,submitted_at desc);
comment on table public.professional_profile_submissions is 'Private proposed profile changes. Approval records a review decision only; publication requires the existing administrator clinic editing and Trust Passport verification workflow.';


-- 20261220061345 professional_rescue_submissions
create table public.professional_rescue_submissions (
id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade, submitted_by uuid not null default auth.uid() references auth.users(id), proposed_changes jsonb not null check(jsonb_typeof(proposed_changes)='object' and proposed_changes<>'{}'::jsonb and octet_length(proposed_changes::text)<=16000 and (proposed_changes-array['street_acceptance','species','consultation_charge','subsidized_treatment','free_consultation','emergency_assistance','hospitalization','transport','ngo_collaboration','helpline','concession_conditions'])='{}'::jsonb), status text not null default 'pending' check(status in ('pending','approved','rejected')), submitted_at timestamptz not null default now(), reviewed_by uuid references auth.users(id), reviewed_at timestamptz, review_remarks text not null default '' check(length(review_remarks)<=2000), check((status='pending' and reviewed_by is null and reviewed_at is null) or (status in ('approved','rejected') and reviewed_by is not null and reviewed_at is not null and reviewed_by<>submitted_by)));
alter table public.professional_rescue_submissions enable row level security;
revoke all on public.professional_rescue_submissions from public,anon,authenticated;
grant select on public.professional_rescue_submissions to authenticated;
grant insert(clinic_id,proposed_changes) on public.professional_rescue_submissions to authenticated;
grant update(status,review_remarks) on public.professional_rescue_submissions to authenticated;
create policy rescue_proposal_read on public.professional_rescue_submissions for select to authenticated using ((select health_private.is_health_admin()) or exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_rescue_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy rescue_proposal_insert on public.professional_rescue_submissions for insert to authenticated with check(submitted_by=(select auth.uid()) and status='pending' and exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_rescue_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy rescue_proposal_review on public.professional_rescue_submissions for update to authenticated using ((select health_private.is_health_admin()) and status='pending' and submitted_by<>(select auth.uid())) with check((select health_private.is_health_admin()) and submitted_by<>(select auth.uid()) and status in ('approved','rejected'));
create trigger rescue_proposal_review_stamp before update on public.professional_rescue_submissions for each row execute function health_private.profile_submission_review_stamp();
create index rescue_proposal_clinic_status on public.professional_rescue_submissions(clinic_id,status,submitted_at desc);
comment on table public.professional_rescue_submissions is 'Private proposals only; approval does not modify verified rescue support or publication.';

-- 20261220061350 professional_team_management
create function health_private.is_assigned_team_member(p_clinic uuid) returns boolean language sql stable security definer set search_path='' as $$ select auth.uid() is not null and exists(select 1 from public.vetnow_staff where clinic_id=p_clinic and user_id=auth.uid()) $$;
revoke all on function health_private.is_assigned_team_member(uuid) from public,anon,authenticated;
grant execute on function health_private.is_assigned_team_member(uuid) to authenticated;
drop policy staff_read on public.vetnow_staff;
create policy staff_read on public.vetnow_staff for select to authenticated using ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id));
drop policy staff_add on public.vetnow_staff;
create policy staff_add on public.vetnow_staff for insert to authenticated with check ((select health_private.is_health_admin()) and user_id<>(select auth.uid()));
drop policy staff_role_admin_update on public.vetnow_staff;
create policy staff_role_admin_update on public.vetnow_staff for update to authenticated using ((select health_private.is_health_admin()) and user_id<>(select auth.uid())) with check ((select health_private.is_health_admin()) and user_id<>(select auth.uid()));
drop policy staff_remove on public.vetnow_staff;
create policy staff_remove on public.vetnow_staff for delete to authenticated using ((select health_private.is_health_admin()) and user_id<>(select auth.uid()));
create function health_private.validate_team_account() returns trigger language plpgsql security definer set search_path='' as $$ begin if not exists(select 1 from auth.users where id=new.user_id and email_confirmed_at is not null) then raise exception 'Existing confirmed account required';end if;return new;end $$;
revoke all on function health_private.validate_team_account() from public,anon,authenticated;
create trigger validate_team_account before insert on public.vetnow_staff for each row execute function health_private.validate_team_account();

-- 20261220061355 professional_notification_reads
create table public.professional_notification_reads(user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,clinic_id uuid not null references public.clinics(id) on delete cascade,event_key text not null check(length(event_key) between 1 and 180),read_at timestamptz not null default now(),primary key(user_id,clinic_id,event_key));
alter table public.professional_notification_reads enable row level security;
revoke all on public.professional_notification_reads from public,anon,authenticated;
grant select,delete on public.professional_notification_reads to authenticated;
grant insert(clinic_id,event_key) on public.professional_notification_reads to authenticated;
create policy notification_read_select on public.professional_notification_reads for select to authenticated using(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create policy notification_read_insert on public.professional_notification_reads for insert to authenticated with check(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create policy notification_read_delete on public.professional_notification_reads for delete to authenticated using(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create function public.professional_notification_feed(p_clinic uuid) returns table(event_key text,category text,detail text,event_at timestamptz) language sql stable security invoker set search_path='' as $$
select n.event_key,n.category,n.detail,n.event_at from (
select 'appointment:'||id::text as event_key,'Appointments'::text as category, 'Appointment event: '||event_kind||coalesce(' · '||new_status,'') as detail,occurred_at as event_at from public.appointment_events where clinic_id=p_clinic
union all select 'upcoming:'||id::text||':'||extract(epoch from requested_at)::text,'Upcoming','Upcoming appointment · '||status,requested_at from public.appointment_requests where clinic_id=p_clinic and status in ('requested','confirmed') and requested_at>=now() and requested_at<now()+interval '7 days'
union all select 'schedule:'||id::text,'Schedule','VetNow schedule changed',changed_at from public.vetnow_audit where clinic_id=p_clinic
union all select 'profile:'||id::text,'Profile','Profile proposal '||status,reviewed_at from public.professional_profile_submissions where clinic_id=p_clinic and reviewed_at is not null
union all select 'rescue:'||id::text,'Rescue','Rescue proposal '||status,reviewed_at from public.professional_rescue_submissions where clinic_id=p_clinic and reviewed_at is not null
union all select 'pricing:'||id::text||':'||extract(epoch from updated_at)::text,'Pricing',case when reviewed_at is not null then 'Treatment price reviewed' else 'Treatment price pending review or changed' end,updated_at from public.pricing_entries where clinic_id=p_clinic
) n where auth.uid() is not null and (health_private.is_health_admin() or health_private.is_assigned_team_member(p_clinic)) order by n.event_at desc limit 200
$$;
revoke all on function public.professional_notification_feed(uuid) from public,anon,authenticated;
grant execute on function public.professional_notification_feed(uuid) to authenticated;

-- 20261220061401 professional_preferences
create table public.professional_preferences(user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,language text not null default 'en' check(language in ('en','hi')),appointments boolean not null default true,schedule boolean not null default true,profile boolean not null default true,rescue boolean not null default true,pricing boolean not null default true);
alter table public.professional_preferences enable row level security;
revoke all on public.professional_preferences from public,anon,authenticated;
grant select on public.professional_preferences to authenticated;
grant insert(language,appointments,schedule,profile,rescue,pricing),update(language,appointments,schedule,profile,rescue,pricing) on public.professional_preferences to authenticated;
create policy preferences_read on public.professional_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy preferences_insert on public.professional_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy preferences_update on public.professional_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

-- 20261220061405 directory_invoker_security
alter view public.vetnow_directory set (security_invoker=true);
alter view public.smart_directory set (security_invoker=true);


-- 20261220061410 secure_public_directory_projections
create or replace function health_private.public_available_slot_rows()
returns table(id uuid,clinic_id uuid,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select s.id,s.clinic_id,s.starts_at,s.ends_at,s.updated_at
 from public.vetnow_slots s join public.public_clinics c on c.id=s.clinic_id
 where s.is_open and s.starts_at>now()
 and (select count(*) from public.appointment_requests a where a.slot_id=s.id and a.status in ('requested','confirmed'))<s.capacity
$$;
revoke all on function health_private.public_available_slot_rows() from public,anon,authenticated;
grant execute on function health_private.public_available_slot_rows() to anon,authenticated;
create or replace view public.vetnow_available with (security_barrier=true,security_invoker=true) as
select id,clinic_id,starts_at,ends_at,updated_at from health_private.public_available_slot_rows();
create or replace function health_private.public_capability_rows()
returns table(clinic_id uuid,capability text,status text)
language sql stable security definer set search_path=''
as $$
 select a.clinic_id,a.capability,case when a.claim='declared' and a.reviewed_at is not null and a.reviewed_by is not null then 'verified'::text else a.claim end
 from public.clinic_capabilities a join public.public_clinics c on c.id=a.clinic_id
$$;
revoke all on function health_private.public_capability_rows() from public,anon,authenticated;
grant execute on function health_private.public_capability_rows() to anon,authenticated;
create or replace view public.public_capabilities with (security_barrier=true,security_invoker=true) as
select clinic_id,capability,status from health_private.public_capability_rows();
