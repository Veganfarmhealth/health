-- B-40: make clinic operation authorization fail closed for suspended or terminated sessions.
-- Important: SECURITY DEFINER RPCs invoke can_operate while executing as their owner.
-- Therefore RLS on vetnow_staff alone is not a sufficient account-enforcement boundary.
create or replace function health_private.can_operate(p_clinic uuid,p_scope text)
returns boolean
language sql
stable
security invoker
set search_path=''
as $scope$
 select auth.uid() is not null
 and p_clinic is not null
 and health_private.health_account_usable()
 and p_scope in ('appointment','clinical','schedule','pricing')
 and (
  health_private.is_health_admin()
  or exists(
   select 1 from public.vetnow_staff s
   where s.clinic_id=p_clinic
    and s.user_id=(select auth.uid())
    and (
     s.professional_role in ('legacy_staff','clinic_owner','clinic_administrator')
     or (s.professional_role='veterinarian' and p_scope in ('appointment','clinical','schedule'))
     or (s.professional_role='receptionist' and p_scope in ('appointment','schedule'))
    )
  )
 );
$scope$;
revoke all on function health_private.can_operate(uuid,text) from public,anon;
grant execute on function health_private.can_operate(uuid,text) to authenticated;
comment on function health_private.can_operate(uuid,text) is
 'Per-clinic least-privilege operation gate. Explicit live-session and account-enforcement check is mandatory even inside SECURITY DEFINER RPC callers; receptionist cannot complete visits or manage pricing.';
