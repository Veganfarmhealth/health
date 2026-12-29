-- A-11 Trust Score stage 1: private score history and 60% neutral starting score.
-- No deduction or appeal decision writer is exposed yet. Emergency assistance,
-- clinical care, payment, medical eligibility and provider discovery MUST NOT
-- depend on this score. All enforcement and score changes are out of scope.
create table public.vfh_trust_score_events (
 id uuid primary key default extensions.gen_random_uuid(),
 account_id uuid not null references auth.users(id) on delete restrict,
 event_kind text not null check(event_kind in ('verified_no_show','appeal_reversal','independent_correction')),
 delta smallint not null check(delta between -100 and 100 and delta<>0),
 appointment_id uuid references public.appointment_requests(id) on delete restrict,
 decided_by uuid not null references auth.users(id) on delete restrict,
 private_reason text not null check(char_length(btrim(private_reason)) between 20 and 1200),
 created_at timestamptz not null default now(),
 check(event_kind<>'verified_no_show' or (delta<0 and appointment_id is not null)),
 check(event_kind<>'appeal_reversal' or delta>0)
);
create index vfh_trust_score_account_history
 on public.vfh_trust_score_events(account_id,created_at desc,id desc);
create unique index vfh_trust_score_one_no_show_per_appointment
 on public.vfh_trust_score_events(appointment_id) where event_kind='verified_no_show';
alter table public.vfh_trust_score_events enable row level security;
revoke all on public.vfh_trust_score_events from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_trust_score_events for each row
 execute function health_private.reject_enforced_account_mutation();

-- No API accepts an arbitrary account identifier. A signed-in account can only
-- read its own private history. The source-of-truth baseline is always 60.
create function public.vfh_my_trust_score()
returns jsonb language sql stable security definer set search_path='' as $body$
 with entries as (
  select e.id,e.event_kind,e.delta,e.appointment_id,e.created_at
  from public.vfh_trust_score_events e
  where e.account_id=(select auth.uid())
 ),
 score as (
  select pg_catalog.greatest(0,pg_catalog.least(100,60+coalesce(sum(delta),0)))::integer as value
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
comment on table public.vfh_trust_score_events is
 'Private A-11 trust ledger. Empty by default, 60% base, no client event mutation. Verified deductions and independent score appeals are NOT activated.';
comment on function public.vfh_my_trust_score() is
 'Owner-only read. 0-40 low; 41-70 neutral; 71-100 good. Never an emergency eligibility gate.';
