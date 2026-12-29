-- A-11 Stage 1: authenticated, owner-reported follow-up after verified treatment.
-- Observations are not diagnoses. No automated clinical decisions or external notifications.
create table public.vfh_treatment_followup_checkins(
 id uuid primary key default extensions.gen_random_uuid(),
 treatment_id uuid not null references public.vfh_treatment_completions(id) on delete restrict,
 animal_id uuid not null references public.customer_animals(id) on delete restrict,
 owner_id uuid not null references auth.users(id) on delete restrict,
 observed_on date not null default current_date,
 appetite text not null check(appetite in ('normal','reduced','none','unknown')),
 activity text not null check(activity in ('normal','reduced','immobile','unknown')),
 observation text not null check(char_length(btrim(observation)) between 10 and 800),
 reported_at timestamptz not null default now(),
 review_state text not null default 'pending' check(review_state in ('pending','reviewed','followup_advised')),
 reviewer_id uuid references auth.users(id),
 reviewer_note text check(reviewer_note is null or char_length(btrim(reviewer_note)) between 10 and 800),
 reviewed_at timestamptz,
 unique(treatment_id,owner_id,observed_on),
 check((review_state='pending' and reviewer_id is null and reviewed_at is null and reviewer_note is null)
   or (review_state<>'pending' and reviewer_id is not null and reviewed_at is not null and reviewer_note is not null))
);
create index vfh_followup_animal_time on public.vfh_treatment_followup_checkins(animal_id,reported_at desc);
create index vfh_followup_review_queue on public.vfh_treatment_followup_checkins(review_state,reported_at desc);
alter table public.vfh_treatment_followup_checkins enable row level security;
revoke all on public.vfh_treatment_followup_checkins from public,anon,authenticated;
-- All access uses narrow signed-in RPCs; direct select/write grants are deliberately absent.
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_treatment_followup_checkins for each row
 execute function health_private.reject_enforced_account_mutation();

create function public.vfh_submit_treatment_followup(
 p_treatment uuid,p_appetite text,p_activity text,p_observation text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare t public.vfh_treatment_completions%rowtype; result uuid;actor uuid:=(select auth.uid());
begin
 if actor is null or not health_private.health_account_usable() then
  raise exception 'Active signed-in animal owner required';end if;
 if p_treatment is null or p_appetite is null or p_appetite not in ('normal','reduced','none','unknown')
  or p_activity is null or p_activity not in ('normal','reduced','immobile','unknown')
  or char_length(btrim(coalesce(p_observation,''))) not between 10 and 800 then
  raise exception 'Valid owner-reported recovery observation required';end if;
 select * into t from public.vfh_treatment_completions where id=p_treatment for share;
 if not found or not exists(select 1 from public.customer_animals a
  where a.id=t.animal_id and a.user_id=actor) then
  raise exception 'Current animal owner and treatment required';end if;
 if t.completed_at>now() or t.completed_at<now()-interval '90 days'
  or t.outcome='fully_recovered' then
  raise exception 'This treatment has no active follow-up window';end if;
 insert into public.vfh_treatment_followup_checkins
 (treatment_id,animal_id,owner_id,appetite,activity,observation)
 values(t.id,t.animal_id,actor,p_appetite,p_activity,btrim(p_observation))
 returning id into result;
 return result;
end $body$;
revoke all on function public.vfh_submit_treatment_followup(uuid,text,text,text) from public,anon;
grant execute on function public.vfh_submit_treatment_followup(uuid,text,text,text) to authenticated;

create function public.vfh_review_treatment_followup(
 p_checkin uuid,p_needs_followup boolean,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare c public.vfh_treatment_followup_checkins%rowtype;t public.vfh_treatment_completions%rowtype;
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 or p_needs_followup is null or char_length(btrim(coalesce(p_note,''))) not between 10 and 800
 then raise exception 'Current verified clinician review and note required';end if;
 select * into c from public.vfh_treatment_followup_checkins where id=p_checkin for update;
 if not found or c.review_state<>'pending' then raise exception 'Pending follow-up not found';end if;
 select * into t from public.vfh_treatment_completions where id=c.treatment_id;
 if (select auth.uid()) is distinct from t.doctor_id
 or not exists(select 1 from public.customer_animals a where a.id=t.animal_id and a.user_id=c.owner_id)
 or not public.vfh_vet_has_care_consent(t.animal_id,t.clinic_id)
 or not health_private.is_reviewed_verified_professional((select auth.uid()),t.clinic_id,'veterinarian') then
  raise exception 'Assigned verified treating veterinarian and current owner consent required';end if;
 update public.vfh_treatment_followup_checkins set
  review_state=case when p_needs_followup then 'followup_advised' else 'reviewed' end,
  reviewer_id=(select auth.uid()),reviewer_note=btrim(p_note),reviewed_at=now()
 where id=c.id;
 return true;
end $body$;
revoke all on function public.vfh_review_treatment_followup(uuid,boolean,text) from public,anon;
grant execute on function public.vfh_review_treatment_followup(uuid,boolean,text) to authenticated;

create function public.vfh_my_treatment_followups()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(
  pg_catalog.jsonb_build_object('treatment_id',t.id,'animal_id',t.animal_id,
   'outcome',t.outcome,'completed_at',t.completed_at,'follow_up_at',t.follow_up_at,
   'checkins',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'id',c.id,'observed_on',c.observed_on,'appetite',c.appetite,'activity',c.activity,
     'observation',c.observation,'review_state',c.review_state,
     'reviewer_note',c.reviewer_note,'reviewed_at',c.reviewed_at)
     order by c.reported_at desc) from public.vfh_treatment_followup_checkins c
     where c.treatment_id=t.id and c.owner_id=(select auth.uid())),'[]'::jsonb))
  order by t.completed_at desc)
 from (select t.* from public.vfh_treatment_completions t
 join public.customer_animals a on a.id=t.animal_id
 where a.user_id=(select auth.uid()) and t.completed_at>=now()-interval '90 days'
 order by t.completed_at desc limit 50)t),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_my_treatment_followups() from public,anon;
grant execute on function public.vfh_my_treatment_followups() to authenticated;

create function public.vfh_my_clinical_followup_inbox()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'id',c.id,'treatment_id',c.treatment_id,'reported_at',c.reported_at,
 'appetite',c.appetite,'activity',c.activity,'observation',c.observation,
 'review_state',c.review_state,'reviewer_note',c.reviewer_note)
 order by c.reported_at desc)
 from (select c.* from public.vfh_treatment_followup_checkins c
 join public.vfh_treatment_completions t on t.id=c.treatment_id
 join public.customer_animals a on a.id=t.animal_id
 where t.doctor_id=(select auth.uid()) and a.user_id=c.owner_id
 and public.vfh_vet_has_care_consent(t.animal_id,t.clinic_id)
 and health_private.is_reviewed_verified_professional((select auth.uid()),t.clinic_id,'veterinarian')
 order by c.reported_at desc limit 50)c),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_my_clinical_followup_inbox() from public,anon;
grant execute on function public.vfh_my_clinical_followup_inbox() to authenticated;
comment on table public.vfh_treatment_followup_checkins is
 'Private owner observations and treating-vet reviews; no emergency triage, diagnosis, clinical automation, or medical document access.';
