-- A-11: evidence-based no-show accountability. No automatic trust penalties.
-- Clinic staff may report a potential no-show only after the existing appointment
-- state machine marks a confirmed, past appointment no_show.
create table public.vfh_appointment_accountability (
 appointment_id uuid primary key references public.appointment_requests(id) on delete restrict,
 clinic_id uuid not null references public.clinics(id) on delete restrict,
 customer_id uuid not null references auth.users(id) on delete restrict,
 reported_by uuid not null references auth.users(id) on delete restrict,
 reason text not null check(char_length(btrim(reason)) between 20 and 1000),
 reported_at timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','disputed','confirmed','dismissed')),
 customer_statement text check(customer_statement is null or char_length(btrim(customer_statement)) between 20 and 1200),
 disputed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 review_note text check(review_note is null or char_length(btrim(review_note)) between 20 and 1200),
 check ((state in ('pending','disputed') and reviewed_by is null and reviewed_at is null and review_note is null)
     or (state in ('confirmed','dismissed') and reviewed_by is not null and reviewed_at is not null and review_note is not null)),
 check ((state='pending' and customer_statement is null and disputed_at is null)
     or (state in ('disputed','confirmed','dismissed')))
);
create index vfh_accountability_customer_time on public.vfh_appointment_accountability(customer_id,reported_at desc);
create index vfh_accountability_review on public.vfh_appointment_accountability(state,reported_at desc);
alter table public.vfh_appointment_accountability enable row level security;
revoke all on public.vfh_appointment_accountability from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_appointment_accountability for each row
 execute function health_private.reject_enforced_account_mutation();

create table public.vfh_appointment_accountability_events (
 id bigint generated always as identity primary key,
 appointment_id uuid not null references public.vfh_appointment_accountability(appointment_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 event_kind text not null check(event_kind in ('reported','disputed','confirmed','dismissed')),
 details text not null check(char_length(btrim(details)) between 20 and 1200),
 occurred_at timestamptz not null default now()
);
create index vfh_accountability_events_order on public.vfh_appointment_accountability_events(appointment_id,occurred_at,id);
alter table public.vfh_appointment_accountability_events enable row level security;
revoke all on public.vfh_appointment_accountability_events from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_appointment_accountability_events for each row
 execute function health_private.reject_enforced_account_mutation();

create function public.vfh_report_appointment_no_show(p_appointment uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype;
begin
 if not health_private.health_account_usable() then raise exception 'Active account required';end if;
 if char_length(btrim(coalesce(p_reason,''))) not between 20 and 1000 then
  raise exception 'Documented no-show evidence required';end if;
 select * into a from public.appointment_requests where id=p_appointment for update;
 if not found or a.status<>'no_show' or a.requested_at>now()
    or not health_private.can_operate(a.clinic_id,'appointment') then
  raise exception 'Authorized staff and past no-show appointment required';end if;
 insert into public.vfh_appointment_accountability
  (appointment_id,clinic_id,customer_id,reported_by,reason)
 values(a.id,a.clinic_id,a.user_id,(select auth.uid()),btrim(p_reason))
 on conflict(appointment_id) do nothing;
 if not found then return false;end if;
 insert into public.vfh_appointment_accountability_events(appointment_id,actor_id,event_kind,details)
 values(a.id,(select auth.uid()),'reported',btrim(p_reason));
 return true;
end $body$;
revoke all on function public.vfh_report_appointment_no_show(uuid,text) from public,anon;
grant execute on function public.vfh_report_appointment_no_show(uuid,text) to authenticated;

create function public.vfh_dispute_appointment_no_show(p_appointment uuid,p_statement text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare c public.vfh_appointment_accountability%rowtype;
begin
 if not health_private.health_account_usable() then raise exception 'Active account required';end if;
 if char_length(btrim(coalesce(p_statement,''))) not between 20 and 1200 then
  raise exception 'Substantive dispute explanation required';end if;
 select * into c from public.vfh_appointment_accountability where appointment_id=p_appointment for update;
 if not found or c.customer_id is distinct from (select auth.uid()) or c.state<>'pending'
 then return false;end if;
 update public.vfh_appointment_accountability set
  state='disputed',customer_statement=btrim(p_statement),disputed_at=now()
 where appointment_id=c.appointment_id;
 insert into public.vfh_appointment_accountability_events(appointment_id,actor_id,event_kind,details)
 values(c.appointment_id,(select auth.uid()),'disputed',btrim(p_statement));
 return true;
end $body$;
revoke all on function public.vfh_dispute_appointment_no_show(uuid,text) from public,anon;
grant execute on function public.vfh_dispute_appointment_no_show(uuid,text) to authenticated;

create function public.vfh_review_appointment_no_show(p_appointment uuid,p_confirm boolean,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare c public.vfh_appointment_accountability%rowtype;
begin
 if not health_private.is_health_admin() then raise exception 'Independent administrator required';end if;
 if p_confirm is null or char_length(btrim(coalesce(p_note,''))) not between 20 and 1200 then
  raise exception 'Documented independent decision required';end if;
 select * into c from public.vfh_appointment_accountability where appointment_id=p_appointment for update;
 if not found or c.state not in ('pending','disputed') then return false;end if;
 -- Reviewer must be independent of the reporter, patient, and clinic team.
 if c.reported_by=(select auth.uid()) or c.customer_id=(select auth.uid())
  or exists(select 1 from public.vetnow_staff s where s.clinic_id=c.clinic_id
    and s.user_id=(select auth.uid())) then
  raise exception 'Independent reviewer without clinic conflict required';end if;
 update public.vfh_appointment_accountability set
  state=case when p_confirm then 'confirmed' else 'dismissed' end,
  reviewed_by=(select auth.uid()),reviewed_at=now(),review_note=btrim(p_note)
 where appointment_id=c.appointment_id;
 insert into public.vfh_appointment_accountability_events(appointment_id,actor_id,event_kind,details)
 values(c.appointment_id,(select auth.uid()),case when p_confirm then 'confirmed' else 'dismissed' end,btrim(p_note));
 -- Deliberately NO change to Trust Score, appointment status or emergency care.
 return true;
end $body$;
revoke all on function public.vfh_review_appointment_no_show(uuid,boolean,text) from public,anon;
grant execute on function public.vfh_review_appointment_no_show(uuid,boolean,text) to authenticated;

create function public.vfh_my_appointment_accountability()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'appointment_id',a.appointment_id,'reported_at',a.reported_at,
  'reason',a.reason,'state',a.state,'customer_statement',a.customer_statement,
  'disputed_at',a.disputed_at,'review_note',a.review_note,'reviewed_at',a.reviewed_at
 ) order by a.reported_at desc)
 from (select * from public.vfh_appointment_accountability
   where customer_id=(select auth.uid()) order by reported_at desc limit 50)a),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_my_appointment_accountability() from public,anon;
grant execute on function public.vfh_my_appointment_accountability() to authenticated;

comment on table public.vfh_appointment_accountability is
 'Private independently reviewable no-show evidence. Never automatically changes Trust Score or emergency treatment eligibility.';
