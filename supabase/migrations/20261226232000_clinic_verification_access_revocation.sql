-- Feature 10: permanently revoke clinic assignments when a verified clinic is suspended/unpublished.
create function health_private.require_current_verified_clinic_staff()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is not null and not exists (
  select 1 from public.clinics c where c.id=new.clinic_id
   and c.verification_status='approved' and c.active is true and c.published is true
 ) then raise exception 'Active independently verified clinic required for professional access';
 end if;
 return new;
end $$;
revoke all on function health_private.require_current_verified_clinic_staff() from public,anon,authenticated;
create trigger require_current_verified_clinic_staff
before insert or update of clinic_id,user_id,professional_role on public.vetnow_staff
for each row execute function health_private.require_current_verified_clinic_staff();

create function health_private.revoke_access_on_clinic_verification_loss()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.verification_status='approved' and old.active is true and old.published is true
   and (new.verification_status is distinct from 'approved'
        or new.active is distinct from true or new.published is distinct from true) then
  update public.professional_staff_invitations set revoked_at=now()
   where clinic_id=new.id and accepted_at is null and revoked_at is null;
  delete from public.vetnow_staff where clinic_id=new.id;
 end if;
 return new;
end $$;
revoke all on function health_private.revoke_access_on_clinic_verification_loss() from public,anon,authenticated;
create trigger revoke_access_on_clinic_verification_loss
after update of verification_status,active,published on public.clinics
for each row execute function health_private.revoke_access_on_clinic_verification_loss();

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
 if not exists(select 1 from public.clinics
  where id=p_clinic and verification_status='approved' and active is true and published is true)
 then raise exception 'Active verified clinic required'; end if;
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
 if not exists(select 1 from public.clinics where id=i.clinic_id
  and verification_status='approved' and active is true and published is true)
 then raise exception 'Clinic verification unavailable'; end if;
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
