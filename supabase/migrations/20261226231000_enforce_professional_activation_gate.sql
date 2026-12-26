-- Enforce reviewed verified professional activation at all authenticated staff entry points.
create function health_private.is_reviewed_verified_professional(p_user uuid,p_clinic uuid,p_role text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.professional_onboarding_applications a
 join public.clinics c on c.id=p_clinic
 where a.applicant_id=p_user and a.requested_role=p_role and a.status='approved'
 and a.reviewed_by<>a.applicant_id
 and c.active is true and c.published is true and c.verification_status='approved'
 and c.identity_checked_at is not null and c.registration_checked_at is not null
 and c.qualifications_checked_at is not null and c.clinic_checked_at is not null
 and lower(btrim(c.name))=lower(btrim(a.clinic_name))
 and lower(btrim(c.city))=lower(btrim(a.city))
 and lower(btrim(c.state))=lower(btrim(a.state))
 and c.pin_code=a.pin_code
 and lower(btrim(c.registration_number))=lower(btrim(a.registration_number))
 and lower(btrim(c.registration_authority))=lower(btrim(a.registration_authority))) $$;
revoke all on function health_private.is_reviewed_verified_professional(uuid,uuid,text) from public,anon,authenticated;

create function health_private.enforce_verified_professional_role()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is not null and new.professional_role in ('veterinarian','clinic_owner')
  and not health_private.is_reviewed_verified_professional(new.user_id,new.clinic_id,new.professional_role)
 then raise exception 'Independently reviewed professional and verified clinic required'; end if;
 return new;
end $$;
revoke all on function health_private.enforce_verified_professional_role() from public,anon,authenticated;
create trigger require_verified_professional_role
before insert or update of user_id,clinic_id,professional_role on public.vetnow_staff
for each row execute function health_private.enforce_verified_professional_role();

create or replace function public.issue_professional_invitation(p_clinic uuid,p_user uuid,p_role text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() or p_user=(select auth.uid())
 then raise exception 'Administrator required'; end if;
 if p_role in ('veterinarian','clinic_owner')
 then raise exception 'Professional role requires independent onboarding and verified clinic activation'; end if;
 if p_role not in ('receptionist','clinic_administrator')
 then raise exception 'Unsupported staff role'; end if;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null)
 then raise exception 'Confirmed account required'; end if;
 insert into public.professional_staff_invitations(clinic_id,user_id,professional_role,issued_by)
 values(p_clinic,p_user,p_role,(select auth.uid())) returning id into result;
 return result;
end $$;
revoke all on function public.issue_professional_invitation(uuid,uuid,text) from public,anon;
grant execute on function public.issue_professional_invitation(uuid,uuid,text) to authenticated;

create or replace function public.accept_professional_invitation(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i public.professional_staff_invitations%rowtype;
begin
 select * into i from public.professional_staff_invitations
 where id=p_id and user_id=(select auth.uid()) and accepted_at is null
 and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation unavailable'; end if;
 if i.professional_role in ('veterinarian','clinic_owner') then
  if i.onboarding_application_id is null or not exists(
   select 1 from public.professional_onboarding_applications
   where id=i.onboarding_application_id and applicant_id=i.user_id
   and requested_role=i.professional_role and status='approved')
   or not health_private.is_reviewed_verified_professional(i.user_id,i.clinic_id,i.professional_role)
  then raise exception 'Independent review or clinic verification unavailable'; end if;
 end if;
 if exists(select 1 from public.vetnow_staff
 where clinic_id=i.clinic_id and user_id=i.user_id) then raise exception 'Membership already exists'; end if;
 insert into public.vetnow_staff(clinic_id,user_id,professional_role)
 values(i.clinic_id,i.user_id,i.professional_role);
 update public.professional_staff_invitations set accepted_at=now() where id=i.id;
 return true;
end $$;
revoke all on function public.accept_professional_invitation(uuid) from public,anon;
grant execute on function public.accept_professional_invitation(uuid) to authenticated;
