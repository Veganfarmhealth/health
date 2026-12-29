-- Feature 10: authenticated professional onboarding applications.
-- A review decision NEVER creates vetnow_staff membership or a public listing.
-- Independent credential, clinic and veterinary-registration checks still apply.
create table public.professional_onboarding_applications (
 id uuid primary key default pg_catalog.gen_random_uuid(),
 applicant_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 requested_role text not null check(requested_role in ('veterinarian','clinic_owner')),
 professional_name text not null check(length(btrim(professional_name)) between 3 and 120),
 registration_number text not null check(length(btrim(registration_number)) between 3 and 80),
 registration_authority text not null check(length(btrim(registration_authority)) between 3 and 120),
 clinic_name text not null check(length(btrim(clinic_name)) between 3 and 160),
 city text not null check(length(btrim(city)) between 2 and 80),
 state text not null check(length(btrim(state)) between 2 and 80),
 pin_code text not null check(pin_code ~ '^[0-9]{6}$'),
 submitted_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 review_note text not null default '' check(length(review_note)<=2000),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 check(
  (status='pending' and reviewed_by is null and reviewed_at is null)
  or (status in ('approved','rejected') and reviewed_by is not null and reviewed_at is not null and reviewed_by<>applicant_id)
 )
);
create unique index professional_one_pending_application
 on public.professional_onboarding_applications(applicant_id) where status='pending';
create index professional_application_review_queue
 on public.professional_onboarding_applications(status,submitted_at);
alter table public.professional_onboarding_applications enable row level security;
revoke all on public.professional_onboarding_applications from public,anon,authenticated;
grant select on public.professional_onboarding_applications to authenticated;
grant insert(applicant_id,requested_role,professional_name,registration_number,registration_authority,clinic_name,city,state,pin_code)
 on public.professional_onboarding_applications to authenticated;
create policy professional_application_owner_or_admin_read
 on public.professional_onboarding_applications for select to authenticated
 using(applicant_id=(select auth.uid()) or (select health_private.is_health_admin()));
create policy professional_application_self_submit
 on public.professional_onboarding_applications for insert to authenticated
 with check(applicant_id=(select auth.uid()) and status='pending'
  and reviewed_by is null and reviewed_at is null);

-- Only an independently authenticated platform administrator can record a
-- decision. No role, clinic, Trust Passport or public-profile mutation occurs.
create function public.review_professional_onboarding(
 p_application_id uuid,p_decision text,p_review_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare requested public.professional_onboarding_applications%rowtype;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator review required';
 end if;
 if p_decision not in ('approved','rejected') or p_review_note is null
   or length(btrim(p_review_note)) < 15 or length(p_review_note) > 2000 then
  raise exception 'A valid decision and substantive private review note are required';
 end if;
 select * into requested from public.professional_onboarding_applications
 where id=p_application_id for update;
 if not found or requested.status<>'pending' or requested.applicant_id=(select auth.uid()) then
  raise exception 'Pending independent application required';
 end if;
 update public.professional_onboarding_applications
  set status=p_decision,review_note=btrim(p_review_note),
      reviewed_by=(select auth.uid()),reviewed_at=now()
 where id=requested.id;
 return true;
end $$;
revoke all on function public.review_professional_onboarding(uuid,text,text) from public,anon;
grant execute on function public.review_professional_onboarding(uuid,text,text) to authenticated;
comment on table public.professional_onboarding_applications is
 'Private application review only. Approval does not verify a credential, create clinic membership, or publish a listing. Administrators must independently establish those separately.';
