-- Early Access B: permanent reviewed professional identity -> one lifetime 90-day
-- trial. This is an entitlement ledger, NOT a commission or payment engine.
-- Only trusted service-side reviewers may provision the private identity links.
create table health_private.vfh_doctor_verified_identities(
 id uuid primary key default extensions.gen_random_uuid(),
 registration_authority text not null check(char_length(btrim(registration_authority)) between 2 and 160),
 registration_number text not null check(char_length(btrim(registration_number)) between 3 and 160),
 independently_verified_by uuid not null references auth.users(id) on delete restrict,
 evidence_reference text not null check(char_length(btrim(evidence_reference)) between 20 and 240),
 independently_verified_at timestamptz not null default now()
);
create unique index vfh_doctor_verified_credential_unique
 on health_private.vfh_doctor_verified_identities(
  health_private.normalize_professional_identifier(registration_authority),
  health_private.normalize_professional_identifier(registration_number)
 );
alter table health_private.vfh_doctor_verified_identities enable row level security;
revoke all on health_private.vfh_doctor_verified_identities from public,anon,authenticated;

create table health_private.vfh_doctor_identity_accounts(
 account_id uuid primary key references auth.users(id) on delete restrict,
 identity_id uuid not null references health_private.vfh_doctor_verified_identities(id) on delete restrict,
 reviewed_by uuid not null references auth.users(id) on delete restrict,
 review_evidence text not null check(char_length(btrim(review_evidence)) between 20 and 240),
 linked_at timestamptz not null default now(),
 check(account_id<>reviewed_by)
);
create index vfh_doctor_identity_accounts_identity on health_private.vfh_doctor_identity_accounts(identity_id);
alter table health_private.vfh_doctor_identity_accounts enable row level security;
revoke all on health_private.vfh_doctor_identity_accounts from public,anon,authenticated;

create table health_private.vfh_doctor_lifetime_trials(
 identity_id uuid primary key references health_private.vfh_doctor_verified_identities(id) on delete restrict,
 started_at timestamptz not null default now(),
 first_account_id uuid not null references auth.users(id) on delete restrict,
 first_clinic_id uuid not null references public.clinics(id) on delete restrict
);
alter table health_private.vfh_doctor_lifetime_trials enable row level security;
revoke all on health_private.vfh_doctor_lifetime_trials from public,anon,authenticated;

create function health_private.vfh_reject_trial_rewrite() returns trigger
language plpgsql set search_path='' as $body$
begin
 raise exception 'Lifetime doctor identity and first trial start are immutable; independent audited correction required';
end $body$;
revoke all on function health_private.vfh_reject_trial_rewrite() from public,anon,authenticated;
create trigger vfh_doctor_lifetime_trials_immutable before update or delete
 on health_private.vfh_doctor_lifetime_trials for each row
 execute function health_private.vfh_reject_trial_rewrite();
create trigger vfh_doctor_identity_accounts_immutable before update or delete
 on health_private.vfh_doctor_identity_accounts for each row
 execute function health_private.vfh_reject_trial_rewrite();
create trigger vfh_doctor_verified_identities_immutable before update or delete
 on health_private.vfh_doctor_verified_identities for each row
 execute function health_private.vfh_reject_trial_rewrite();

-- This RPC is invoked only when the authenticated professional dashboard has
-- opened a VERIFIED veterinarian's selected clinic. It cannot mint a new
-- identity, infer equality from an email/phone, or reset a prior trial.
create function public.begin_verified_doctor_dashboard_trial(p_clinic uuid)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare v_identity_id uuid; started timestamptz; v_account_id uuid:=(select auth.uid());
begin
 if v_account_id is null or not health_private.health_account_usable() then
  raise exception 'Current active doctor authentication required';
 end if;
 if p_clinic is null or not exists(
  select 1 from public.vetnow_staff s
  join public.clinics c on c.id=s.clinic_id
  where s.user_id=v_account_id and s.clinic_id=p_clinic
   and s.professional_role='veterinarian'
   and c.active and c.published and c.verification_status='approved'
   and c.identity_checked_at is not null and c.registration_checked_at is not null
   and c.qualifications_checked_at is not null and c.clinic_checked_at is not null
 ) or not health_private.is_reviewed_verified_professional(v_account_id,p_clinic,'veterinarian') then
  raise exception 'Currently verified veterinarian and active assigned clinic required';
 end if;
 -- Existing disputed credential identities must be independently reviewed.
 if exists(
  select 1 from public.professional_onboarding_applications a
  join health_private.professional_identity_review_cases c on c.application_id=a.id
  where a.applicant_id=v_account_id and a.requested_role='veterinarian'
    and c.status in ('pending','needs_evidence')
 ) then
  return pg_catalog.jsonb_build_object('status','identity_review_required');
 end if;
 select l.identity_id into v_identity_id
 from health_private.vfh_doctor_identity_accounts l
 join health_private.vfh_doctor_verified_identities v on v.id=l.identity_id
 join public.clinics c on c.id=p_clinic
 where l.account_id=v_account_id
   and l.reviewed_by<>v_account_id
   and v.independently_verified_by<>v_account_id
   and health_private.normalize_professional_identifier(v.registration_authority)=
       health_private.normalize_professional_identifier(c.registration_authority)
   and health_private.normalize_professional_identifier(v.registration_number)=
       health_private.normalize_professional_identifier(c.registration_number);
 if v_identity_id is null then
  return pg_catalog.jsonb_build_object('status','identity_review_required');
 end if;
 insert into health_private.vfh_doctor_lifetime_trials(identity_id,first_account_id,first_clinic_id)
 values(v_identity_id,v_account_id,p_clinic)
 on conflict(identity_id) do nothing;
 select t.started_at into started from health_private.vfh_doctor_lifetime_trials t
  where t.identity_id=v_identity_id;
 return pg_catalog.jsonb_build_object(
  'status',case when now()<started+interval '90 days' then 'trial_active' else 'trial_ended' end,
  'started_at',started,'ends_at',started+interval '90 days',
  'commission_state','not_calculated_unpaid_events_are_not_receipts');
end $body$;
revoke all on function public.begin_verified_doctor_dashboard_trial(uuid) from public,anon;
grant execute on function public.begin_verified_doctor_dashboard_trial(uuid) to authenticated;
comment on function public.begin_verified_doctor_dashboard_trial(uuid) is
 'Identity-linked verified doctor dashboard opening starts lifetime 90-day clock once. No fee collection, commission eligibility, identity linking or Welfare allocation is performed.';
