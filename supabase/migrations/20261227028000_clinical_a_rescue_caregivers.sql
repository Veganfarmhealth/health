-- A-06 Feature 12: independent observation-only caregiver delegation for rescued
-- animals. Custody is not ownership. No medical records, photo or clinic privileges.
create table public.rescue_caregiver_grants(
 id uuid primary key default extensions.gen_random_uuid(),
 rescue_id uuid not null references public.rescue_animal_registry(id) on delete cascade,
 sponsor_id uuid not null references auth.users(id),
 caregiver_id uuid references auth.users(id),
 token_hash bytea not null unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 accepted_at timestamptz,
 revoked_at timestamptz,
 check(expires_at>created_at and expires_at<=created_at+interval '168 hours'),
 check((caregiver_id is null and accepted_at is null) or
       (caregiver_id is not null and accepted_at is not null)),
 check(sponsor_id is distinct from caregiver_id)
);
create index rescue_caregiver_active_idx on public.rescue_caregiver_grants(rescue_id,expires_at)
 where revoked_at is null;
alter table public.rescue_caregiver_grants enable row level security;
revoke all on public.rescue_caregiver_grants from public,anon,authenticated;
grant select(id,rescue_id,sponsor_id,caregiver_id,expires_at,created_at,accepted_at,revoked_at)
 on public.rescue_caregiver_grants to authenticated;

create function health_private.rescue_current_coordinator(p_rescue uuid)
returns boolean language sql stable security definer set search_path='' as $body$
 select health_private.health_account_usable() and exists(
  select 1 from public.rescue_animal_registry r where r.id=p_rescue
  and coalesce(r.owner_user_id,r.registered_by)=(select auth.uid()));
$body$;
revoke all on function health_private.rescue_current_coordinator(uuid) from public,anon;
grant execute on function health_private.rescue_current_coordinator(uuid) to authenticated;
create policy rescue_caregiver_coordinator_only on public.rescue_caregiver_grants
 for select to authenticated using(
  health_private.rescue_current_coordinator(rescue_id)
  and sponsor_id=(select auth.uid()));

create table public.rescue_caregiver_audit(
 id bigint generated always as identity primary key,
 grant_id uuid not null references public.rescue_caregiver_grants(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 event_kind text not null check(event_kind in ('invited','accepted','revoked','ownership_changed','observation_created')),
 happened_at timestamptz not null default now()
);
alter table public.rescue_caregiver_audit enable row level security;
revoke all on public.rescue_caregiver_audit from public,anon,authenticated;
grant select on public.rescue_caregiver_audit to authenticated;
create policy rescue_caregiver_audit_coordinator on public.rescue_caregiver_audit for select to authenticated
 using(exists(select 1 from public.rescue_caregiver_grants g
  where g.id=grant_id and health_private.rescue_current_coordinator(g.rescue_id)));

create table public.rescue_caregiver_observations(
 id uuid primary key default extensions.gen_random_uuid(),
 rescue_id uuid not null references public.rescue_animal_registry(id) on delete cascade,
 grant_id uuid not null references public.rescue_caregiver_grants(id),
 author_id uuid not null references auth.users(id),
 observation text not null check(length(btrim(observation)) between 10 and 800),
 recorded_at timestamptz not null default now()
);
create index rescue_caregiver_obs_animal_time on public.rescue_caregiver_observations(rescue_id,recorded_at desc);
alter table public.rescue_caregiver_observations enable row level security;
revoke all on public.rescue_caregiver_observations from public,anon,authenticated;
grant select on public.rescue_caregiver_observations to authenticated;
create policy rescue_observations_active_roles on public.rescue_caregiver_observations
 for select to authenticated using(health_private.health_account_usable()
 and (health_private.rescue_current_coordinator(rescue_id)
  or (author_id=(select auth.uid()) and exists(
    select 1 from public.rescue_caregiver_grants g
    join public.rescue_animal_registry r on r.id=g.rescue_id
    where g.id=grant_id and g.rescue_id=rescue_id
    and g.caregiver_id=(select auth.uid())
    and g.sponsor_id=coalesce(r.owner_user_id,r.registered_by)
    and g.accepted_at is not null and g.revoked_at is null and g.expires_at>now()))));

create function public.invite_rescue_caregiver(p_rescue uuid,p_hours integer,p_confirm boolean)
returns text language plpgsql security definer set search_path='' as $body$
declare r public.rescue_animal_registry%rowtype;secret text; grant_id uuid;actor uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable() or p_confirm is distinct from true
 or p_hours is null or p_hours not between 1 and 168 then
 raise exception 'Current rescue coordinator must explicitly authorize 1-168 hour access';end if;
 select * into r from public.rescue_animal_registry where id=p_rescue for update;
 if not found or actor is distinct from coalesce(r.owner_user_id,r.registered_by)
 then raise exception 'Only the current verified owner or ownerless rescuer may invite';end if;
 if (select count(*) from public.rescue_caregiver_grants g
  where g.rescue_id=r.id and g.revoked_at is null and g.expires_at>now())>=10
 then raise exception 'Ten active rescue invitations maximum';end if;
 secret=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.rescue_caregiver_grants(rescue_id,sponsor_id,token_hash,expires_at)
 values(r.id,actor,pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')),
 now()+make_interval(hours=>p_hours)) returning id into grant_id;
 insert into public.rescue_caregiver_audit(grant_id,actor_id,event_kind)
 values(grant_id,actor,'invited');
 return 'vfh-rescue-care:v1:'||secret;
end $body$;
revoke all on function public.invite_rescue_caregiver(uuid,integer,boolean) from public,anon;
grant execute on function public.invite_rescue_caregiver(uuid,integer,boolean) to authenticated;

create function public.accept_rescue_caregiver(p_token text,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $body$
declare r public.rescue_animal_registry%rowtype;g public.rescue_caregiver_grants%rowtype;
 target uuid;actor uuid:=(select auth.uid());secret text;
begin
 if not health_private.health_account_usable() or p_confirm is distinct from true
  or p_token is null or p_token !~ '^vfh-rescue-care:v1:[0-9a-f]{48}$'
 then raise exception 'Signed-in caregiver must explicitly accept a valid token';end if;
 secret=substring(p_token from length('vfh-rescue-care:v1:')+1);
 select rescue_id into target from public.rescue_caregiver_grants
 where token_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8'));
 if target is null then raise exception 'Invitation unavailable';end if;
 -- Registry first, then grant, to serialize ownership changes and acceptance.
 select * into r from public.rescue_animal_registry where id=target for update;
 select * into g from public.rescue_caregiver_grants
 where token_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')) for update;
 if not found or g.rescue_id is distinct from r.id or g.revoked_at is not null
  or g.expires_at<=now() or g.accepted_at is not null or g.caregiver_id is not null
  or g.sponsor_id is distinct from coalesce(r.owner_user_id,r.registered_by)
  or actor=g.sponsor_id then raise exception 'Invitation revoked, expired or no longer authorized';end if;
 update public.rescue_caregiver_grants
 set caregiver_id=actor,accepted_at=now(),
  token_hash=pg_catalog.sha256(extensions.gen_random_bytes(32))
 where id=g.id;
 insert into public.rescue_caregiver_audit(grant_id,actor_id,event_kind)
 values(g.id,actor,'accepted');
 return g.id;
end $body$;
revoke all on function public.accept_rescue_caregiver(text,boolean) from public,anon;
grant execute on function public.accept_rescue_caregiver(text,boolean) to authenticated;

create function public.revoke_rescue_caregiver(p_grant uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare r public.rescue_animal_registry%rowtype;g public.rescue_caregiver_grants%rowtype;target uuid;actor uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable() then raise exception 'Active account required';end if;
 select rescue_id into target from public.rescue_caregiver_grants where id=p_grant;
 if target is null then raise exception 'Rescue caregiver grant unavailable';end if;
 select * into r from public.rescue_animal_registry where id=target for update;
 select * into g from public.rescue_caregiver_grants where id=p_grant for update;
 if not found or g.revoked_at is not null
  or (actor is distinct from g.caregiver_id and
   (actor is distinct from coalesce(r.owner_user_id,r.registered_by)
    or actor is distinct from g.sponsor_id)) then
  raise exception 'Current rescue coordinator or recipient required';end if;
 update public.rescue_caregiver_grants
 set revoked_at=now(),token_hash=pg_catalog.sha256(extensions.gen_random_bytes(32))
 where id=g.id;
 insert into public.rescue_caregiver_audit(grant_id,actor_id,event_kind) values(g.id,actor,'revoked');
 return true;
end $body$;
revoke all on function public.revoke_rescue_caregiver(uuid) from public,anon;
grant execute on function public.revoke_rescue_caregiver(uuid) to authenticated;

create function public.rescue_caregiver_inbox()
returns table(grant_id uuid,rescue_id uuid,animal_label text,expires_at timestamptz)
language sql stable security definer set search_path='' as $body$
 select g.id,r.id,r.animal_label,g.expires_at
 from public.rescue_caregiver_grants g
 join public.rescue_animal_registry r on r.id=g.rescue_id
 where health_private.health_account_usable() and g.caregiver_id=(select auth.uid())
  and g.sponsor_id=coalesce(r.owner_user_id,r.registered_by)
  and g.accepted_at is not null and g.revoked_at is null and g.expires_at>now()
 order by g.accepted_at desc limit 100;
$body$;
revoke all on function public.rescue_caregiver_inbox() from public,anon;
grant execute on function public.rescue_caregiver_inbox() to authenticated;

create function public.record_rescue_caregiver_observation(p_rescue uuid,p_observation text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare r public.rescue_animal_registry%rowtype;g public.rescue_caregiver_grants%rowtype;result uuid;
begin
 if not health_private.health_account_usable() or p_observation is null
  or length(btrim(p_observation)) not between 10 and 800 then
  raise exception 'Valid non-diagnostic caregiver observation required';end if;
 select * into r from public.rescue_animal_registry where id=p_rescue for share;
 if not found then raise exception 'Rescue identity not found';end if;
 select * into g from public.rescue_caregiver_grants
 where rescue_id=p_rescue and caregiver_id=(select auth.uid())
  and sponsor_id=coalesce(r.owner_user_id,r.registered_by)
  and accepted_at is not null and revoked_at is null and expires_at>now()
 order by accepted_at desc limit 1 for share;
 if not found then raise exception 'Current ownerless rescue caregiver grant required';end if;
 insert into public.rescue_caregiver_observations(rescue_id,grant_id,author_id,observation)
 values(r.id,g.id,(select auth.uid()),btrim(p_observation)) returning id into result;
 insert into public.rescue_caregiver_audit(grant_id,actor_id,event_kind)
 values(g.id,(select auth.uid()),'observation_created');
 return result;
end $body$;
revoke all on function public.record_rescue_caregiver_observation(uuid,text) from public,anon;
grant execute on function public.record_rescue_caregiver_observation(uuid,text) to authenticated;

-- Claim approvals and ownership transfers already UPDATE rescue_animal_registry.
-- The new current owner must invite caregivers anew. No former rescuer retains
-- observation permissions by possession of a previously granted token.
create function health_private.revoke_rescue_care_on_owner_change()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if old.owner_user_id is distinct from new.owner_user_id then
  with revoked as (
   update public.rescue_caregiver_grants g
   set revoked_at=now(),token_hash=pg_catalog.sha256(extensions.gen_random_bytes(32))
   where g.rescue_id=new.id and g.revoked_at is null
   returning g.id
  )
  insert into public.rescue_caregiver_audit(grant_id,actor_id,event_kind)
  select id,(select auth.uid()),'ownership_changed' from revoked;
 end if;
 return new;
end $body$;
revoke all on function health_private.revoke_rescue_care_on_owner_change() from public,anon,authenticated;
create trigger revoke_rescue_care_when_owner_changes
 after update of owner_user_id on public.rescue_animal_registry
 for each row execute function health_private.revoke_rescue_care_on_owner_change();

comment on table public.rescue_caregiver_grants is
 'Time-limited, single-use, observation-only caregiver grants for rescue identities; ownership changes revoke all grants. No clinical or owner powers.';
