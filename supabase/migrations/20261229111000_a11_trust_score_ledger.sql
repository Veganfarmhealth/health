-- A-11: independently recorded, appealable reliability ledger.
-- Safety: trust score must NEVER gate booking, treatment, emergency, medical records,
-- clinic verification or customer eligibility. No automatic deductions.
create table health_private.a11_trust_events (
 id uuid primary key default extensions.gen_random_uuid(),
 subject_id uuid not null references auth.users(id) on delete restrict,
 subject_kind text not null check (subject_kind in ('customer','doctor')),
 appointment_id uuid references public.appointment_requests(id) on delete restrict,
 event_kind text not null check (event_kind in ('verified_attendance','verified_completion','verified_followup',
 'verified_rescue','verified_customer_no_show','verified_professional_no_show',
 'manual_correction','appeal_reversal')),
 delta integer not null check (delta between -20 and 20),
 evidence_note text not null check (length(btrim(evidence_note)) between 20 and 1000),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 reversed_event_id uuid unique references health_private.a11_trust_events(id) on delete restrict,
 check (reversed_event_id is null or event_kind='appeal_reversal')
);
create index a11_trust_subject_time on health_private.a11_trust_events(subject_id,subject_kind,created_at desc);
create table health_private.a11_trust_appeals (
 id uuid primary key default extensions.gen_random_uuid(),
 event_id uuid not null references health_private.a11_trust_events(id) on delete restrict,
 subject_id uuid not null references auth.users(id) on delete restrict,
 reason text not null check (length(btrim(reason)) between 20 and 2000),
 status text not null default 'pending' check (status in ('pending','accepted','rejected')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 review_note text,
 unique(event_id,subject_id),
 check ((status='pending' and reviewed_at is null and reviewed_by is null and review_note is null)
 or (status<>'pending' and reviewed_at is not null and reviewed_by is not null
 and length(btrim(review_note)) between 20 and 1000))
);
alter table health_private.a11_trust_events enable row level security;
alter table health_private.a11_trust_appeals enable row level security;
revoke all on health_private.a11_trust_events,health_private.a11_trust_appeals from public,anon,authenticated;

create function public.a11_my_reliability()
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare score integer; appeal_count integer;
begin
 if not health_private.health_account_usable() then raise exception 'Active account required';end if;
 select greatest(0,least(100,60+coalesce(sum(e.delta),0)))::integer into score
 from health_private.a11_trust_events e where e.subject_id=(select auth.uid()) and e.subject_kind='customer';
 select count(*) into appeal_count from health_private.a11_trust_appeals a
 where a.subject_id=(select auth.uid()) and a.status='pending';
 return jsonb_build_object('score',score,
  'classification',case when score<=40 then 'low' when score<=70 then 'neutral' else 'good' end,
  'pending_appeals',appeal_count,'emergency_eligibility_unchanged',true,
  'automatic_deductions_enabled',false);
end $body$;
revoke all on function public.a11_my_reliability() from public,anon;
grant execute on function public.a11_my_reliability() to authenticated;

create function public.a11_my_reliability_history()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.event_kind,
 'delta',e.delta,'created_at',e.created_at,'reversed_event_id',e.reversed_event_id,
 'appeal_status',(select a.status from health_private.a11_trust_appeals a
 where a.event_id=e.id and a.subject_id=(select auth.uid()))) order by e.created_at desc)
 from (select * from health_private.a11_trust_events where subject_id=(select auth.uid())
 and subject_kind='customer' order by created_at desc limit 100)e),'[]'::jsonb) end;
$body$;
revoke all on function public.a11_my_reliability_history() from public,anon;
grant execute on function public.a11_my_reliability_history() to authenticated;

create function public.a11_appeal_reliability_event(p_event uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare rec health_private.a11_trust_events%rowtype; result uuid;
begin
 if not health_private.health_account_usable() or length(btrim(coalesce(p_reason,''))) not between 20 and 2000
 then raise exception 'Active account and substantive appeal required';end if;
 select * into rec from health_private.a11_trust_events where id=p_event;
 if not found or rec.subject_id is distinct from (select auth.uid())
 or rec.subject_kind<>'customer' or rec.delta>=0 or rec.reversed_event_id is not null
 or rec.event_kind='appeal_reversal' or exists(select 1 from health_private.a11_trust_events r
 where r.reversed_event_id=rec.id)
 then raise exception 'Only an unreversed negative customer event may be appealed';end if;
 insert into health_private.a11_trust_appeals(event_id,subject_id,reason)
 values(rec.id,(select auth.uid()),btrim(p_reason)) returning id into result;
 return result;
end $body$;
revoke all on function public.a11_appeal_reliability_event(uuid,text) from public,anon;
grant execute on function public.a11_appeal_reliability_event(uuid,text) to authenticated;

create function public.a11_admin_record_reliability(
 p_subject uuid,p_kind text,p_appointment uuid,p_event_kind text,p_delta integer,p_evidence text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare result uuid; booking public.appointment_requests%rowtype;
begin
 if not health_private.is_health_admin() then raise exception 'Independent administrator required';end if;
 if p_kind not in ('customer','doctor') or p_event_kind not in
 ('verified_attendance','verified_completion','verified_followup','verified_rescue',
  'verified_customer_no_show','verified_professional_no_show','manual_correction')
 or p_delta is null or p_delta not between -20 and 20
 or p_delta=0 or length(btrim(coalesce(p_evidence,''))) not between 20 and 1000
 then raise exception 'Valid evidence-backed reliability adjustment required';end if;
 if not exists(select 1 from auth.users where id=p_subject) then raise exception 'Account unavailable';end if;
 if p_kind='customer' and p_event_kind='verified_professional_no_show'
 then raise exception 'Doctor-caused cancellation must never penalize customer';end if;
 if p_event_kind='verified_customer_no_show' and (p_kind<>'customer' or p_delta>=0)
 then raise exception 'Only verified customer no-show can deduct customer reliability';end if;
 if p_event_kind='verified_professional_no_show' and (p_kind<>'doctor' or p_delta>=0)
 then raise exception 'Only verified doctor no-show can deduct doctor reliability';end if;
 if p_event_kind in ('verified_attendance','verified_completion','verified_followup','verified_rescue')
 and p_delta<=0 then raise exception 'Positive evidence cannot produce a deduction';end if;
 if p_appointment is not null then
  select * into booking from public.appointment_requests where id=p_appointment for share;
  if not found then raise exception 'Appointment unavailable';end if;
  if p_kind='customer' and booking.user_id is distinct from p_subject
  then raise exception 'Customer and appointment do not match';end if;
 end if;
 if p_event_kind in ('verified_customer_no_show','verified_professional_no_show') and p_appointment is null
 then raise exception 'Verified no-show requires an appointment';end if;
 if p_event_kind='verified_customer_no_show' and not exists(
  select 1 from public.appointment_events log
  where log.appointment_id=p_appointment and log.new_status='no_show'
    and log.event_kind='status_changed'
 ) then raise exception 'A recorded clinic no-show status audit is required';end if;
 if p_event_kind='verified_customer_no_show' and booking.status is distinct from 'no_show'
 then raise exception 'Only a formally recorded customer no-show may produce a deduction';end if;
 -- A status alone is not enough: require a matching appointment participant and
 -- prevent duplicate deductions arising from repeated administrator clicks.
 if p_event_kind='verified_customer_no_show' and exists(
  select 1 from health_private.a11_trust_events previous
  where previous.subject_id=p_subject
  and previous.appointment_id=p_appointment
  and previous.event_kind=p_event_kind
  and previous.reversed_event_id is null
 ) then raise exception 'No-show already recorded for this appointment';end if;
 if p_kind='doctor' and p_event_kind='verified_professional_no_show' and
  (p_appointment is null or not exists(
   select 1 from public.vetnow_staff s
   where s.user_id=p_subject and s.clinic_id=booking.clinic_id
   and s.professional_role='veterinarian'
  )) then raise exception 'Doctor must belong to the appointment clinic';end if;
 if p_kind='customer' and p_delta<0 and p_event_kind not in ('verified_customer_no_show','manual_correction')
 then raise exception 'Customer deductions require verified customer no-show or independent correction';end if;
 insert into health_private.a11_trust_events
 (subject_id,subject_kind,appointment_id,event_kind,delta,evidence_note,created_by)
 values(p_subject,p_kind,p_appointment,p_event_kind,p_delta,btrim(p_evidence),(select auth.uid()))
 returning id into result;
 return result;
end $body$;
revoke all on function public.a11_admin_record_reliability(uuid,text,uuid,text,integer,text) from public,anon;
grant execute on function public.a11_admin_record_reliability(uuid,text,uuid,text,integer,text) to authenticated;

create function public.a11_admin_review_reliability_appeal(
 p_appeal uuid,p_accept boolean,p_review_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a health_private.a11_trust_appeals%rowtype; e health_private.a11_trust_events%rowtype;
begin
 if not health_private.is_health_admin() or p_accept is null
 or length(btrim(coalesce(p_review_note,''))) not between 20 and 1000
 then raise exception 'Independent administrator and written decision required';end if;
 select * into a from health_private.a11_trust_appeals where id=p_appeal for update;
 if not found or a.status<>'pending' then raise exception 'Pending appeal required';end if;
 select * into e from health_private.a11_trust_events where id=a.event_id for update;
 if not found then raise exception 'Event unavailable';end if;
 if p_accept then
  if exists(select 1 from health_private.a11_trust_events where reversed_event_id=e.id)
  then raise exception 'Event already reversed';end if;
  insert into health_private.a11_trust_events
  (subject_id,subject_kind,appointment_id,event_kind,delta,evidence_note,created_by,reversed_event_id)
  values(e.subject_id,e.subject_kind,e.appointment_id,'appeal_reversal',-e.delta,
  btrim(p_review_note),(select auth.uid()),e.id);
 end if;
 update health_private.a11_trust_appeals set
 status=case when p_accept then 'accepted' else 'rejected' end,
 reviewed_at=now(),reviewed_by=(select auth.uid()),review_note=btrim(p_review_note)
 where id=a.id;
 return true;
end $body$;
revoke all on function public.a11_admin_review_reliability_appeal(uuid,boolean,text) from public,anon;
grant execute on function public.a11_admin_review_reliability_appeal(uuid,boolean,text) to authenticated;
comment on table health_private.a11_trust_events is
 'Manual audit-only reliability ledger; never an eligibility or medical-care gate. No automated deductions.';
