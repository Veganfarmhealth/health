-- B-18: narrowly scoped clinic-owner / clinic-administrator receptionist invitations.
-- No role elevation, direct membership writes, or credential verification is granted.
create function public.issue_clinic_receptionist_invitation(
 p_clinic uuid,p_user uuid
) returns uuid
language plpgsql security definer set search_path='' as $body$
declare result uuid; actor uuid := (select auth.uid());
begin
 if actor is null or not health_private.health_account_usable() then
  raise exception 'Active authenticated account required' using errcode='42501';
 end if;
 if not exists(
  select 1 from public.vetnow_staff s
  where s.clinic_id=p_clinic and s.user_id=actor
    and s.professional_role in ('clinic_owner','clinic_administrator')
 ) then
  raise exception 'Clinic owner or clinic administrator permission required' using errcode='42501';
 end if;
 if not exists(
  select 1 from public.clinics c where c.id=p_clinic
   and c.active is true and c.published is true and c.verification_status='approved'
 ) then
  raise exception 'A currently verified clinic is required';
 end if;
 if p_user is null or p_user=actor or not exists(
  select 1 from auth.users u where u.id=p_user and u.email_confirmed_at is not null
 ) then
  raise exception 'A different existing account with confirmed email is required';
 end if;
 if exists(select 1 from public.vetnow_staff s where s.clinic_id=p_clinic and s.user_id=p_user) then
  raise exception 'Account is already assigned to this clinic';
 end if;
 if exists(select 1 from public.professional_staff_invitations i
  where i.clinic_id=p_clinic and i.user_id=p_user and i.professional_role='receptionist'
   and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()) then
  raise exception 'An active receptionist invitation already exists';
 end if;
 insert into public.professional_staff_invitations(clinic_id,user_id,professional_role,issued_by)
 values(p_clinic,p_user,'receptionist',actor) returning id into result;
 return result;
end $body$;
revoke all on function public.issue_clinic_receptionist_invitation(uuid,uuid) from public,anon;
grant execute on function public.issue_clinic_receptionist_invitation(uuid,uuid) to authenticated;
comment on function public.issue_clinic_receptionist_invitation(uuid,uuid) is
 'B-18 least-privilege team workflow: assigned clinic owners and clinic administrators may invite an existing confirmed account as receptionist only. Acceptance is required; no direct role or credential grant.';
