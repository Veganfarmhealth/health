-- Platform administrator issues account-bound invitations; acceptance never verifies credentials.
create table public.professional_staff_invitations (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 professional_role text not null check (professional_role in ('clinic_owner','veterinarian','clinic_administrator','receptionist')),
 issued_by uuid not null references auth.users(id),
 expires_at timestamptz not null default now()+interval '48 hours',
 accepted_at timestamptz,
 revoked_at timestamptz
);
alter table public.professional_staff_invitations enable row level security;
revoke all on public.professional_staff_invitations from public,anon,authenticated;
grant select on public.professional_staff_invitations to authenticated;
create policy invitation_read on public.professional_staff_invitations for select to authenticated using (user_id=auth.uid() or health_private.is_health_admin());
create function public.issue_professional_invitation(p_clinic uuid,p_user uuid,p_role text) returns uuid language plpgsql security definer set search_path='' as $body$
declare result uuid;
begin
 if auth.uid() is null or not health_private.is_health_admin() or p_user=auth.uid() then raise exception 'Administrator required'; end if;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'Confirmed account required'; end if;
 insert into public.professional_staff_invitations(clinic_id,user_id,professional_role,issued_by) values(p_clinic,p_user,p_role,auth.uid()) returning id into result;
 return result;
end $body$;
create function public.accept_professional_invitation(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $body$
declare i public.professional_staff_invitations%rowtype;
begin
 select * into i from public.professional_staff_invitations where id=p_id and user_id=auth.uid() and accepted_at is null and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation unavailable'; end if;
 if exists(select 1 from public.vetnow_staff where clinic_id=i.clinic_id and user_id=i.user_id) then raise exception 'Membership already exists'; end if;
 insert into public.vetnow_staff(clinic_id,user_id,professional_role) values(i.clinic_id,i.user_id,i.professional_role);
 update public.professional_staff_invitations set accepted_at=now() where id=i.id;
 return true;
end $body$;
create function public.revoke_professional_invitation(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $body$
begin
 if auth.uid() is null or not health_private.is_health_admin() then raise exception 'Administrator required'; end if;
 update public.professional_staff_invitations set revoked_at=now() where id=p_id and accepted_at is null and revoked_at is null;
 return found;
end $body$;
revoke all on function public.issue_professional_invitation(uuid,uuid,text),public.accept_professional_invitation(uuid),public.revoke_professional_invitation(uuid) from public,anon;
grant execute on function public.issue_professional_invitation(uuid,uuid,text),public.accept_professional_invitation(uuid),public.revoke_professional_invitation(uuid) to authenticated;
-- Revoking an existing membership invalidates outstanding invitations for that account/clinic.
create function health_private.invalidate_staff_invitations() returns trigger language plpgsql security definer set search_path='' as $body$
begin
 update public.professional_staff_invitations set revoked_at=now() where clinic_id=old.clinic_id and user_id=old.user_id and accepted_at is null and revoked_at is null;
 return old;
end $body$;
revoke all on function health_private.invalidate_staff_invitations() from public,anon,authenticated;
create trigger invalidate_staff_invitations after delete on public.vetnow_staff for each row execute function health_private.invalidate_staff_invitations();
