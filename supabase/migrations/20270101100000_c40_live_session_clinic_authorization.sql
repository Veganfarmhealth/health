-- C-40: make every authenticated database/Storage request depend on a live GoTrue session.
-- Deleting auth.sessions revokes refresh tokens, but an already issued JWT is still
-- cryptographically valid until expiry. Bind RLS and RPC gates to the JWT session_id.
create or replace function health_private.health_account_usable()
returns boolean
language sql
stable
security definer
set search_path=''
as $body$
 select (select auth.uid()) is not null
 and exists(
  select 1 from auth.sessions s
  where s.id::text=(select auth.jwt()->>'session_id')
   and s.user_id=(select auth.uid())
 )
 and not exists(
  select 1 from public.health_account_enforcements e
  where e.user_id=(select auth.uid())
   and e.enforcement_status in ('suspended','permanently_banned')
 );
$body$;
revoke all on function health_private.health_account_usable() from public,anon;
grant execute on function health_private.health_account_usable() to authenticated;
comment on function health_private.health_account_usable() is
 'Fail closed unless the JWT belongs to a currently existing GoTrue session and the account is not suspended or permanently banned.';

-- Preserve C-16 clinic withdrawal checks while adding the explicit live-session
-- predicate needed by SECURITY DEFINER RPC callers.
create or replace function health_private.can_operate(p_clinic uuid,p_scope text)
returns boolean
language sql
stable
security invoker
set search_path=''
as $scope$
 select (select auth.uid()) is not null
 and health_private.health_account_usable()
 and p_clinic is not null
 and p_scope in ('appointment','clinical','schedule','pricing')
 and (
  health_private.is_health_admin()
  or (
   exists(
    select 1 from public.clinics c
    where c.id=p_clinic and c.active is true and c.published is true
     and c.verification_status='approved'
   )
   and exists(
    select 1 from public.vetnow_staff s
    where s.clinic_id=p_clinic and s.user_id=(select auth.uid())
     and (
      s.professional_role in ('legacy_staff','clinic_owner','clinic_administrator')
      or (s.professional_role='veterinarian' and p_scope in ('appointment','clinical','schedule'))
      or (s.professional_role='receptionist' and p_scope in ('appointment','schedule'))
     )
   )
  )
 );
$scope$;
revoke all on function health_private.can_operate(uuid,text) from public,anon;
grant execute on function health_private.can_operate(uuid,text) to authenticated;

create or replace function health_private.can_schedule(p_clinic uuid)
returns boolean
language sql
stable
security invoker
set search_path=''
as $scope$
 select (select auth.uid()) is not null
 and health_private.health_account_usable()
 and (
  health_private.is_health_admin()
  or (
   exists(
    select 1 from public.clinics c
    where c.id=p_clinic and c.active is true and c.published is true
     and c.verification_status='approved'
   )
   and exists(
    select 1 from public.vetnow_staff s
    where s.clinic_id=p_clinic and s.user_id=(select auth.uid())
   )
  )
 );
$scope$;
revoke all on function health_private.can_schedule(uuid) from public,anon;
grant execute on function health_private.can_schedule(uuid) to authenticated;
comment on function health_private.can_schedule(uuid) is
 'Clinic schedule authorization requires a live GoTrue session, active verified clinic, and current staff membership.';
