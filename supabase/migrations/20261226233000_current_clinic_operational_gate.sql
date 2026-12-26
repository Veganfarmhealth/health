-- Feature 10 defence in depth: an orphaned or stale staff row does not
-- authorize clinical operations if a clinic loses independent verification.
-- Platform administrators remain able to inspect/manage withdrawn clinics.
create or replace function health_private.can_operate(p_clinic uuid,p_scope text)
returns boolean language sql stable security invoker set search_path='' as $scope$
 select (select auth.uid()) is not null and p_clinic is not null
  and p_scope in ('appointment','clinical','schedule','pricing')
  and (
   health_private.is_health_admin()
   or (
    exists(select 1 from public.clinics c where c.id=p_clinic and c.active is true
      and c.published is true and c.verification_status='approved')
    and exists(
     select 1 from public.vetnow_staff s where s.clinic_id=p_clinic
      and s.user_id=(select auth.uid())
      and (s.professional_role in ('legacy_staff','clinic_owner','clinic_administrator')
       or (s.professional_role='veterinarian' and p_scope in ('appointment','clinical','schedule'))
       or (s.professional_role='receptionist' and p_scope in ('appointment','schedule')))
    )
   )
  );
$scope$;
revoke all on function health_private.can_operate(uuid,text) from public,anon;
grant execute on function health_private.can_operate(uuid,text) to authenticated;

create or replace function health_private.can_schedule(p_clinic uuid)
returns boolean language sql stable security invoker set search_path='' as $scope$
 select (select auth.uid()) is not null and (
  health_private.is_health_admin()
  or (
   exists(select 1 from public.clinics c where c.id=p_clinic and c.active is true
    and c.published is true and c.verification_status='approved')
   and exists(select 1 from public.vetnow_staff s
    where s.clinic_id=p_clinic and s.user_id=(select auth.uid()))
  )
 );
$scope$;
revoke all on function health_private.can_schedule(uuid) from public,anon;
grant execute on function health_private.can_schedule(uuid) to authenticated;
