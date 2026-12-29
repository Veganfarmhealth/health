-- A-11 clinical follow-up eligibility hardening (development only).
-- Hide future-dated treatment records and expose a server-computed eligibility flag.
-- The submission RPC remains the final authorization authority.
create or replace function public.vfh_my_treatment_followups()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(
  pg_catalog.jsonb_build_object('treatment_id',t.id,'animal_id',t.animal_id,
   'outcome',t.outcome,'completed_at',t.completed_at,'follow_up_at',t.follow_up_at,
   'can_submit',t.completed_at<=now() and t.outcome<>'fully_recovered'
    and not exists(select 1 from public.vfh_treatment_followup_checkins today
      where today.treatment_id=t.id and today.owner_id=(select auth.uid())
      and today.observed_on=current_date),
   'checkins',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'id',c.id,'observed_on',c.observed_on,'appetite',c.appetite,'activity',c.activity,
     'observation',c.observation,'review_state',c.review_state,
     'reviewer_note',c.reviewer_note,'reviewed_at',c.reviewed_at)
     order by c.reported_at desc) from public.vfh_treatment_followup_checkins c
     where c.treatment_id=t.id and c.owner_id=(select auth.uid())),'[]'::jsonb))
  order by t.completed_at desc)
 from (select t.* from public.vfh_treatment_completions t
 join public.customer_animals a on a.id=t.animal_id
 where a.user_id=(select auth.uid())
 and t.completed_at between now()-interval '90 days' and now()
 order by t.completed_at desc limit 50)t),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_my_treatment_followups() from public,anon;
grant execute on function public.vfh_my_treatment_followups() to authenticated;
