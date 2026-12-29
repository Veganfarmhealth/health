-- A-11: independently authorized review queue, no direct row grants.
-- Privacy: only reviewer-eligible cases; account contact details are excluded.
create function public.vfh_admin_appointment_accountability_queue()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.is_health_admin() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'appointment_id',c.appointment_id,'clinic_id',c.clinic_id,
  'reported_at',c.reported_at,'reason',c.reason,'state',c.state,
  'customer_statement',c.customer_statement,'disputed_at',c.disputed_at
 ) order by c.reported_at asc)
 from (select a.* from public.vfh_appointment_accountability a
  where a.state in ('pending','disputed')
    and a.reported_by is distinct from (select auth.uid())
    and a.customer_id is distinct from (select auth.uid())
    and not exists(select 1 from public.vetnow_staff staff
     where staff.clinic_id=a.clinic_id and staff.user_id=(select auth.uid()))
  order by a.reported_at asc limit 50)c),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_admin_appointment_accountability_queue() from public,anon;
grant execute on function public.vfh_admin_appointment_accountability_queue() to authenticated;
comment on function public.vfh_admin_appointment_accountability_queue() is
 'Private independent platform-admin review queue; excludes linked clinic workers and reporters. No direct table select.';
