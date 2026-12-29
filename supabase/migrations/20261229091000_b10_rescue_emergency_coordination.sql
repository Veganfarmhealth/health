-- B-10 Stage 1: authenticated rescue coordination and manually confirmed provider availability.
-- This does NOT dispatch ambulances, guarantee emergency response, or expose medical records.
create table public.vfh_rescue_provider_availability(
 provider_id uuid primary key references public.healthcare_network_providers(id) on delete restrict,
 availability text not null check(availability in ('available','busy','offline')),
 observed_at timestamptz not null default now(),
 expires_at timestamptz not null,
 verified_by uuid not null references auth.users(id),
 note text not null check(char_length(btrim(note)) between 12 and 400),
 check(expires_at>observed_at and expires_at<=observed_at+interval '60 minutes')
);
alter table public.vfh_rescue_provider_availability enable row level security;
revoke all on public.vfh_rescue_provider_availability from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_rescue_provider_availability for each row
 execute function health_private.reject_enforced_account_mutation();

create table public.vfh_rescue_emergency_requests(
 id uuid primary key default extensions.gen_random_uuid(),
 rescue_id uuid not null references public.rescue_animal_registry(id) on delete restrict,
 coordinator_id uuid not null references auth.users(id) on delete restrict,
 urgency text not null check(urgency in ('urgent','critical')),
 situation text not null check(char_length(btrim(situation)) between 15 and 800),
 pickup_area text not null check(char_length(btrim(pickup_area)) between 8 and 250),
 provider_id uuid references public.healthcare_network_providers(id) on delete restrict,
 state text not null default 'requested' check(state in ('requested','assigned','accepted','declined','resolved','cancelled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 assigned_at timestamptz,
 closed_at timestamptz,
 last_actor uuid not null references auth.users(id) on delete restrict,
 check(state not in ('assigned','accepted','declined','resolved') or provider_id is not null),
 check(state<>'requested' or provider_id is null),
 check((state in ('resolved','declined','cancelled'))=(closed_at is not null))
);
create unique index vfh_rescue_one_active_emergency on public.vfh_rescue_emergency_requests(rescue_id)
 where state in ('requested','assigned','accepted');
create index vfh_rescue_emergency_queue on public.vfh_rescue_emergency_requests(state,updated_at desc);
alter table public.vfh_rescue_emergency_requests enable row level security;
revoke all on public.vfh_rescue_emergency_requests from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_rescue_emergency_requests for each row
 execute function health_private.reject_enforced_account_mutation();

create table public.vfh_rescue_emergency_events(
 id bigint generated always as identity primary key,
 emergency_id uuid not null references public.vfh_rescue_emergency_requests(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 event_kind text not null check(event_kind in ('requested','assigned','accepted','declined','resolved','cancelled')),
 explanation text not null check(char_length(btrim(explanation)) between 8 and 500),
 occurred_at timestamptz not null default now()
);
create index vfh_rescue_emergency_events_timeline on public.vfh_rescue_emergency_events(emergency_id,occurred_at desc);
alter table public.vfh_rescue_emergency_events enable row level security;
revoke all on public.vfh_rescue_emergency_events from public,anon,authenticated;
create trigger health_account_write_gate before insert or update or delete
 on public.vfh_rescue_emergency_events for each row
 execute function health_private.reject_enforced_account_mutation();

create function public.vfh_admin_set_rescue_availability(
 p_provider uuid,p_state text,p_minutes integer,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
begin
 if not health_private.is_health_admin() then raise exception 'Current verified administrator required';end if;
 if p_state not in ('available','busy','offline') or p_minutes is null
  or p_minutes not between 5 and 60
  or char_length(btrim(coalesce(p_note,''))) not between 12 and 400 then
  raise exception 'Documented provider status and 5-60 minute freshness required';end if;
 if not exists(select 1 from public.healthcare_network_providers p where p.id=p_provider
  and p.approved and p.published and p.active and p.reviewed_by is not null
  and p.verified_at is not null
  and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor',
    'rescue_organization','animal_shelter')) then
  raise exception 'Independently verified active rescue provider required';end if;
 insert into public.vfh_rescue_provider_availability
 (provider_id,availability,observed_at,expires_at,verified_by,note)
 values(p_provider,p_state,now(),now()+make_interval(mins=>p_minutes),(select auth.uid()),btrim(p_note))
 on conflict(provider_id) do update set
 availability=excluded.availability,observed_at=excluded.observed_at,
 expires_at=excluded.expires_at,verified_by=excluded.verified_by,note=excluded.note;
 return true;
end $body$;
revoke all on function public.vfh_admin_set_rescue_availability(uuid,text,integer,text) from public,anon;
grant execute on function public.vfh_admin_set_rescue_availability(uuid,text,integer,text) to authenticated;

create function public.vfh_request_rescue_emergency(
 p_rescue uuid,p_urgency text,p_situation text,p_pickup_area text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare r public.rescue_animal_registry%rowtype; result uuid; actor uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable() or p_urgency not in ('urgent','critical')
 or char_length(btrim(coalesce(p_situation,''))) not between 15 and 800
 or char_length(btrim(coalesce(p_pickup_area,''))) not between 8 and 250 then
  raise exception 'Signed-in coordinator, urgency and rescue details required';end if;
 select * into r from public.rescue_animal_registry where id=p_rescue for update;
 if not found or actor is distinct from coalesce(r.owner_user_id,r.registered_by)
 then raise exception 'Only current rescue coordinator can request help';end if;
 insert into public.vfh_rescue_emergency_requests
 (rescue_id,coordinator_id,urgency,situation,pickup_area,last_actor)
 values(r.id,actor,p_urgency,btrim(p_situation),btrim(p_pickup_area),actor)
 returning id into result;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation)
 values(result,actor,'requested','Rescue coordinator requested emergency coordination');
 return result;
end $body$;
revoke all on function public.vfh_request_rescue_emergency(uuid,text,text,text) from public,anon;
grant execute on function public.vfh_request_rescue_emergency(uuid,text,text,text) to authenticated;

create function public.vfh_cancel_rescue_emergency(p_emergency uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;r public.rescue_animal_registry%rowtype;
begin
 if not health_private.health_account_usable()
 or char_length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
 raise exception 'Authenticated cancellation reason required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found or e.state not in ('requested','assigned') then
 raise exception 'Only pending/unaccepted requests may be cancelled';end if;
 select * into r from public.rescue_animal_registry where id=e.rescue_id;
 if not health_private.is_health_admin()
  and ((select auth.uid()) is distinct from e.coordinator_id
   or (select auth.uid()) is distinct from coalesce(r.owner_user_id,r.registered_by))
 then raise exception 'Only current coordinator or administrator may cancel';end if;
 update public.vfh_rescue_emergency_requests
 set state='cancelled',closed_at=now(),updated_at=now(),last_actor=(select auth.uid())
 where id=e.id;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation)
 values(e.id,(select auth.uid()),'cancelled',btrim(p_reason));
 return true;
end $body$;
revoke all on function public.vfh_cancel_rescue_emergency(uuid,text) from public,anon;
grant execute on function public.vfh_cancel_rescue_emergency(uuid,text) to authenticated;

create function public.vfh_admin_advance_rescue_emergency(
 p_emergency uuid,p_next_state text,p_provider uuid,p_evidence text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;r public.rescue_animal_registry%rowtype;
target uuid;
begin
 if not health_private.is_health_admin() then raise exception 'Administrator required';end if;
 if char_length(btrim(coalesce(p_evidence,''))) not between 12 and 500 then
  raise exception 'Human-confirmed coordination evidence required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found then raise exception 'Emergency coordination request not found';end if;
 select * into r from public.rescue_animal_registry where id=e.rescue_id;
 if e.coordinator_id is distinct from coalesce(r.owner_user_id,r.registered_by) then
  raise exception 'Rescue coordinator changed; close stale request before further action';end if;
 if not ((e.state='requested' and p_next_state='assigned')
 or (e.state='assigned' and p_next_state in ('accepted','declined'))
 or (e.state='accepted' and p_next_state='resolved')) then
  raise exception 'Invalid emergency coordination transition';end if;
 target:=coalesce(p_provider,e.provider_id);
 if e.state='requested' and (p_provider is null or not exists(
 select 1 from public.healthcare_network_providers p
 join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.id=p_provider and p.approved and p.published and p.active
 and p.reviewed_by is not null and p.verified_at is not null
 and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor',
  'rescue_organization','animal_shelter')
 and a.availability='available' and a.expires_at>now()))
 then raise exception 'Current independently verified available provider required';end if;
 if e.state<>'requested' and p_provider is not null and p_provider is distinct from e.provider_id then
  raise exception 'Provider substitution requires separate audited reassignment';end if;
 if not exists(select 1 from public.healthcare_network_providers p
 where p.id=target and p.approved and p.published and p.active
 and p.reviewed_by is not null and p.verified_at is not null)
 then raise exception 'Assigned provider verification revoked';end if;
 update public.vfh_rescue_emergency_requests set
  state=p_next_state,provider_id=target,last_actor=(select auth.uid()),updated_at=now(),
  assigned_at=case when p_next_state='assigned' then now() else assigned_at end,
  closed_at=case when p_next_state in ('declined','resolved') then now() else null end
 where id=e.id;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation)
 values(e.id,(select auth.uid()),p_next_state,btrim(p_evidence));
 return true;
end $body$;
revoke all on function public.vfh_admin_advance_rescue_emergency(uuid,text,uuid,text) from public,anon;
grant execute on function public.vfh_admin_advance_rescue_emergency(uuid,text,uuid,text) to authenticated;

create function public.vfh_my_rescue_emergencies()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.health_account_usable() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'id',e.id,'rescue_id',e.rescue_id,'urgency',e.urgency,
  'situation',e.situation,'pickup_area',e.pickup_area,'state',e.state,
  'provider_name',p.name,'created_at',e.created_at,'updated_at',e.updated_at)
 order by e.created_at desc)
 from (select e.* from public.vfh_rescue_emergency_requests e
 join public.rescue_animal_registry r on r.id=e.rescue_id
 where e.coordinator_id=(select auth.uid())
 and coalesce(r.owner_user_id,r.registered_by)=(select auth.uid())
 order by e.created_at desc limit 50)e
 left join public.healthcare_network_providers p on p.id=e.provider_id
 and p.approved and p.published and p.active and p.verified_at is not null),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_my_rescue_emergencies() from public,anon;
grant execute on function public.vfh_my_rescue_emergencies() to authenticated;

create function public.vfh_admin_rescue_coordination_queue()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.is_health_admin() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'id',e.id,'rescue_id',e.rescue_id,'urgency',e.urgency,
  'situation',e.situation,'pickup_area',e.pickup_area,'state',e.state,
  'provider_id',e.provider_id,'created_at',e.created_at,'updated_at',e.updated_at)
 order by e.created_at desc)
 from (select * from public.vfh_rescue_emergency_requests
 order by created_at desc limit 100)e),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_admin_rescue_coordination_queue() from public,anon;
grant execute on function public.vfh_admin_rescue_coordination_queue() to authenticated;

create function public.vfh_admin_rescue_provider_board()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when not health_private.is_health_admin() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'id',p.id,'name',p.name,'category',p.category,'city',p.city,
 'availability',case when a.expires_at>now() then a.availability else 'unconfirmed' end,
 'expires_at',a.expires_at)
 order by p.name)
 from public.healthcare_network_providers p
 left join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.approved and p.published and p.active and p.reviewed_by is not null
 and p.verified_at is not null and p.category in
 ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor','rescue_organization','animal_shelter')
 limit 100),'[]'::jsonb) end;
$body$;
revoke all on function public.vfh_admin_rescue_provider_board() from public,anon;
grant execute on function public.vfh_admin_rescue_provider_board() to authenticated;
comment on table public.vfh_rescue_emergency_requests is
 'Human-mediated emergency coordination. Assignment, acceptance and resolution require verified human evidence. Never claim automatic dispatch.';
