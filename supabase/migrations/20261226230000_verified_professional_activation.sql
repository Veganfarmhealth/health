-- A reviewed application can create an invitation ONLY after independent clinic
-- registration verification. No immediate staff membership or publication.
-- This joins the existing onboarding decision to the existing opt-in invitation flow.
alter table public.professional_staff_invitations
 add column onboarding_application_id uuid references public.professional_onboarding_applications(id);
create index professional_invitation_application_audit
 on public.professional_staff_invitations(onboarding_application_id)
 where onboarding_application_id is not null;

create function public.issue_reviewed_professional_invitation(
 p_application_id uuid, p_clinic_id uuid)
 returns uuid language plpgsql security definer set search_path='' as $body$
declare
 app public.professional_onboarding_applications%rowtype;
 facility public.clinics%rowtype;
 invitation_id uuid;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() then
  raise exception 'Administrator permission required';
 end if;
 select * into app from public.professional_onboarding_applications
  where id=p_application_id for update;
 if not found or app.status<>'approved' or app.applicant_id=(select auth.uid()) then
  raise exception 'An independently approved professional application is required';
 end if;
 select * into facility from public.clinics
  where id=p_clinic_id for update;
 if not found or facility.active is distinct from true
   or facility.published is distinct from true
   or facility.verification_status is distinct from 'approved'
   or facility.identity_checked_at is null
   or facility.registration_checked_at is null
   or facility.qualifications_checked_at is null
   or facility.clinic_checked_at is null then
  raise exception 'A published, independently verified clinic is required';
 end if;
 -- Never attach an approved application to an unrelated clinic or registration.
 if lower(btrim(facility.name)) is distinct from lower(btrim(app.clinic_name))
   or lower(btrim(facility.city)) is distinct from lower(btrim(app.city))
   or lower(btrim(facility.state)) is distinct from lower(btrim(app.state))
   or facility.pin_code is distinct from app.pin_code
   or lower(btrim(facility.registration_number)) is distinct from lower(btrim(app.registration_number))
   or lower(btrim(facility.registration_authority)) is distinct from lower(btrim(app.registration_authority)) then
  raise exception 'The verified clinic identity must match the reviewed application';
 end if;
 if not exists(select 1 from auth.users
  where id=app.applicant_id and email_confirmed_at is not null) then
  raise exception 'A verified applicant email is required';
 end if;
 if exists(select 1 from public.vetnow_staff
  where clinic_id=facility.id and user_id=app.applicant_id) then
  raise exception 'Professional already assigned to this clinic';
 end if;
 if exists(select 1 from public.professional_staff_invitations
  where clinic_id=facility.id and user_id=app.applicant_id
    and accepted_at is null and revoked_at is null and expires_at>now()) then
  raise exception 'An active invitation already exists';
 end if;
 insert into public.professional_staff_invitations
  (clinic_id,user_id,professional_role,issued_by,onboarding_application_id)
 values(facility.id,app.applicant_id,app.requested_role,(select auth.uid()),app.id)
 returning id into invitation_id;
 return invitation_id;
end $body$;
revoke all on function public.issue_reviewed_professional_invitation(uuid,uuid)
 from public,anon;
grant execute on function public.issue_reviewed_professional_invitation(uuid,uuid)
 to authenticated;
comment on function public.issue_reviewed_professional_invitation(uuid,uuid) is
 'Verified-clinic-bound role invitation from an independently reviewed professional application. Applicant acceptance is required; no direct grant.';

