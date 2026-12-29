-- Developer C: reconcile A-11's appealable reliability ledger with the existing
-- authenticated Trust Score display. These are two private sources, but one
-- customer score. No score is used for booking or emergency eligibility.
-- Preserve the original foundation's synthetic boundary test cases.
create unique index if not exists a11_customer_no_show_single_deduction
 on health_private.a11_trust_events(subject_id,appointment_id)
 where subject_kind='customer' and event_kind='verified_customer_no_show';
create unique index if not exists a11_doctor_no_show_single_deduction
 on health_private.a11_trust_events(subject_id,appointment_id)
 where subject_kind='doctor' and event_kind='verified_professional_no_show';

create or replace function public.vfh_my_trust_score()
returns jsonb language sql stable security definer set search_path='' as $body$
 with entries as (
  select e.id,e.event_kind,e.delta::integer as delta,e.appointment_id,e.created_at
  from public.vfh_trust_score_events e where e.account_id=(select auth.uid())
  union all
  select e.id,e.event_kind,e.delta,e.appointment_id,e.created_at
  from health_private.a11_trust_events e
  where e.subject_id=(select auth.uid()) and e.subject_kind='customer'
 ),
 score as (
  select greatest(0,least(100,60+coalesce(sum(delta),0)))::integer as value
  from entries
 )
 select case when not health_private.health_account_usable() then
  pg_catalog.jsonb_build_object('available',false)
 else pg_catalog.jsonb_build_object(
  'available',true,'score',s.value,
  'classification',case when s.value between 0 and 40 then 'Low reliability'
   when s.value between 41 and 70 then 'Neutral reliability'
   else 'Good reliability' end,
  'emergency_eligible_independent',true,
  'history',coalesce((select pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object('id',e.id,'event_kind',e.event_kind,
      'delta',e.delta,'appointment_id',e.appointment_id,'created_at',e.created_at)
     order by e.created_at desc,e.id desc)
    from (select * from entries order by created_at desc,id desc limit 50)e),'[]'::jsonb),
  'history_count',(select count(*) from entries)
 ) end
 from score s;
$body$;
revoke all on function public.vfh_my_trust_score() from public,anon;
grant execute on function public.vfh_my_trust_score() to authenticated;

-- Care overview must not display a hardcoded 60 after a real independent
-- correction. It draws from the same private, verified score projection.
create or replace function public.a11_my_care_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare current_score jsonb;
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 then raise exception 'Active account required';end if;
 current_score:=public.vfh_my_trust_score();
 if current_score->>'available' is distinct from 'true'
 then raise exception 'Private Trust Score unavailable';end if;
 return pg_catalog.jsonb_build_object(
  'trust_score',(current_score->>'score')::integer,
  'classification',lower(split_part(current_score->>'classification',' ',1)),
  'score_policy','independently_reviewed_manual_adjustments_only',
  'followups',coalesce((select pg_catalog.jsonb_agg(to_jsonb(f)) from (
   select t.id,t.animal_id,a.name,t.follow_up_at,t.outcome,
    case when t.follow_up_at<=now() then 'due' else 'scheduled' end as reminder_state,
    (select max(u.created_at) from public.animal_recovery_updates u where u.animal_id=t.animal_id) as latest_observation
   from public.vfh_treatment_completions t join public.customer_animals a on a.id=t.animal_id
   where a.user_id=(select auth.uid()) and t.follow_up_at is not null
   order by t.follow_up_at desc limit 100) f),'[]'::jsonb),
  'grievances',coalesce((select pg_catalog.jsonb_agg(to_jsonb(g)) from (
   select id,appointment_id,created_at from health_private.a11_grievances
   where owner_id=(select auth.uid()) order by created_at desc limit 100) g),'[]'::jsonb)
 );
end $body$;
revoke all on function public.a11_my_care_overview() from public,anon;
grant execute on function public.a11_my_care_overview() to authenticated;
comment on function public.vfh_my_trust_score() is
 'One owner-only score projection for the foundation and reviewed A11 reliability ledger; never a care eligibility gate.';
