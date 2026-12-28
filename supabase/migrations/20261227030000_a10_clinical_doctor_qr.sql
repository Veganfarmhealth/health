-- A-10: QR for a specifically assigned, independently reviewed veterinarian.
-- Separate from reception check-in tokens. QR contains an opaque random secret only.
-- This initial route requires a persisted owner animal UUID and explicit current clinic consent;
-- legacy and ownerless bookings are deliberately refused rather than guessed.
create table public.vfh_clinical_qr_tokens (
 appointment_id uuid primary key references public.appointment_requests(id) on delete cascade,
 token_hash bytea not null unique,
 issued_by uuid not null references auth.users(id),
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null,
 used_at timestamptz,
 consumed_by uuid references auth.users(id),
 check(expires_at>issued_at)
);
alter table public.vfh_clinical_qr_tokens enable row level security;
revoke all on public.vfh_clinical_qr_tokens from public,anon,authenticated;
-- No direct table reads, including token hashes. RPC-only issuance and redemption.

create table public.vfh_clinical_qr_audit (
 id bigint generated always as identity primary key,
 appointment_id uuid not null references public.appointment_requests(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 doctor_id uuid not null references auth.users(id),
 scanned_at timestamptz not null default now()
);
create index vfh_clinical_qr_audit_appointment on public.vfh_clinical_qr_audit(appointment_id,scanned_at desc);
alter table public.vfh_clinical_qr_audit enable row level security;
revoke all on public.vfh_clinical_qr_audit from public,anon,authenticated;
grant select on public.vfh_clinical_qr_audit to authenticated;
create policy vfh_clinical_qr_audit_admin on public.vfh_clinical_qr_audit
 for select to authenticated using(health_private.health_account_usable() and health_private.is_health_admin());

create function health_private.vfh_is_appointment_doctor(p_appointment uuid,p_clinic uuid,p_animal uuid)
returns boolean language sql stable security definer set search_path='' as $body$
 select health_private.health_account_usable()
 and p_animal is not null
 and health_private.is_reviewed_verified_professional((select auth.uid()),p_clinic,'veterinarian')
 and public.vfh_vet_has_care_consent(p_animal,p_clinic)
 and exists (
  select 1 from public.appointment_requests a
  join public.clinical_slot_doctors d on d.slot_id=a.slot_id and d.clinic_id=a.clinic_id
  join public.vetnow_staff s on s.clinic_id=a.clinic_id and s.user_id=d.doctor_user_id
  where a.id=p_appointment and a.clinic_id=p_clinic and a.animal_id=p_animal
   and a.status='confirmed' and d.doctor_user_id=(select auth.uid())
   and s.professional_role='veterinarian'
 ) $body$;
revoke all on function health_private.vfh_is_appointment_doctor(uuid,uuid,uuid) from public,anon,authenticated;

create function public.issue_vfh_clinical_qr(p_appointment uuid)
returns text language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype; secret text;
begin
 if not health_private.health_account_usable() or p_appointment is null then
  raise exception 'Current authenticated appointment owner required';
 end if;
 select * into a from public.appointment_requests where id=p_appointment for update;
 if not found or a.user_id is distinct from (select auth.uid()) then
  raise exception 'Current appointment owner required';
 end if;
 if a.status<>'confirmed' or a.animal_id is null or a.rescue_case
   or a.requested_at>now()+interval '6 hours'
   or a.requested_at<now()-interval '24 hours' then
  raise exception 'Confirmed near-term appointment with a linked owned animal required';
 end if;
 if not exists(select 1 from public.customer_animals c
  where c.id=a.animal_id and c.user_id=a.user_id) then
  raise exception 'Current verified animal ownership required';
 end if;
 if not exists(select 1 from public.reception_checkins r where r.appointment_id=a.id) then
  raise exception 'Reception check-in required before doctor QR can be issued';
 end if;
 if not exists(select 1 from public.clinical_slot_doctors d
  join public.vetnow_staff s on s.clinic_id=d.clinic_id and s.user_id=d.doctor_user_id
  where d.slot_id=a.slot_id and d.clinic_id=a.clinic_id and s.professional_role='veterinarian'
  and health_private.is_reviewed_verified_professional(d.doctor_user_id,a.clinic_id,'veterinarian')) then
  raise exception 'Independently verified assigned veterinarian required';
 end if;
 secret=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.vfh_clinical_qr_tokens(appointment_id,token_hash,issued_by,expires_at)
 values(a.id,pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')),
  (select auth.uid()),now()+interval '10 minutes')
 on conflict(appointment_id) do update set
  token_hash=excluded.token_hash,issued_by=excluded.issued_by,
  issued_at=now(),expires_at=excluded.expires_at,used_at=null,consumed_by=null;
 return 'vfh-clinical:v1:'||secret;
end $body$;
revoke all on function public.issue_vfh_clinical_qr(uuid) from public,anon;
grant execute on function public.issue_vfh_clinical_qr(uuid) to authenticated;

create function public.scan_vfh_clinical_qr(p_payload text)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype; t public.vfh_clinical_qr_tokens%rowtype;
 patient public.customer_animals%rowtype; permanent_id text; appointment uuid;
begin
 if not health_private.health_account_usable() then
  raise exception 'Current authenticated veterinarian required';
 end if;
 if p_payload is null or p_payload !~ '^vfh-clinical:v1:[0-9a-f]{48}$' then
  raise exception 'Invalid clinical QR';
 end if;
 -- Appointment then token locks are consistent with issuance; recheck token after lock.
 select q.appointment_id into appointment from public.vfh_clinical_qr_tokens q
  where q.token_hash=pg_catalog.sha256(pg_catalog.convert_to(substring(p_payload from 17),'UTF8'));
 if appointment is null then raise exception 'Unknown or rotated clinical QR';end if;
 select * into a from public.appointment_requests where id=appointment for update;
 if not found or a.animal_id is null or a.rescue_case or
  a.requested_at>now()+interval '6 hours' or a.requested_at<now()-interval '24 hours' then
  raise exception 'Appointment cannot be accessed through this clinical QR';
 end if;
 select * into t from public.vfh_clinical_qr_tokens
  where appointment_id=a.id and
   token_hash=pg_catalog.sha256(pg_catalog.convert_to(substring(p_payload from 17),'UTF8'))
  for update;
 if not found or t.used_at is not null or t.expires_at<=now() then
  raise exception 'Expired or already used clinical QR';
 end if;
 if not exists(select 1 from public.reception_checkins r where r.appointment_id=a.id) or
  not health_private.vfh_is_appointment_doctor(a.id,a.clinic_id,a.animal_id) then
  raise exception 'Assigned verified doctor, check-in and current owner consent required';
 end if;
 select * into patient from public.customer_animals
  where id=a.animal_id and user_id=a.user_id;
 if not found then raise exception 'Verified animal ownership unavailable';end if;
 select h.health_id into permanent_id from public.animal_health_ids h where h.animal_id=patient.id;
 update public.vfh_clinical_qr_tokens set used_at=now(),consumed_by=(select auth.uid())
  where appointment_id=a.id;
 insert into public.vfh_clinical_qr_audit(appointment_id,clinic_id,doctor_id)
  values(a.id,a.clinic_id,(select auth.uid()));
 return pg_catalog.jsonb_build_object('appointment_id',a.id,'clinic_id',a.clinic_id,
  'animal_id',patient.id,'animal_name',patient.name,'species',patient.species,
  'animal_health_id',permanent_id,'reason_for_visit',a.reason,
  'appointment_time',a.requested_at);
end $body$;
revoke all on function public.scan_vfh_clinical_qr(text) from public,anon;
grant execute on function public.scan_vfh_clinical_qr(text) to authenticated;
comment on table public.vfh_clinical_qr_tokens is
 'Owner-issued short-lived separate clinical token. Only the independently reviewed doctor assigned to the booked slot can redeem it after check-in and active consent. No patient data in QR.';
