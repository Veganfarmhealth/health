-- QA workstream F: server-side account enforcement for existing Health sessions.
-- A banned JWT can still exist in GoTrue: enforce data denial inside Postgres.
-- Permanent decisions are fail-closed until a separately provisioned senior reviewer exists.
create table health_private.senior_account_enforcers (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table health_private.senior_account_enforcers enable row level security;
revoke all on health_private.senior_account_enforcers from public,anon,authenticated;

create table public.health_account_enforcements (
 user_id uuid primary key references auth.users(id) on delete restrict,
 enforcement_status text not null check(enforcement_status in ('active','suspended','permanently_banned')),
 decided_by uuid not null references auth.users(id),
 reason text not null check(char_length(btrim(reason)) between 15 and 2000),
 updated_at timestamptz not null default now()
);
create table public.health_account_enforcement_audit (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete restrict,
 actor_id uuid not null references auth.users(id),
 previous_status text not null,
 next_status text not null,
 reason text not null,
 occurred_at timestamptz not null default now()
);
create index health_enforcement_audit_order on public.health_account_enforcement_audit(occurred_at desc,id desc);
alter table public.health_account_enforcements enable row level security;
alter table public.health_account_enforcement_audit enable row level security;
revoke all on public.health_account_enforcements,public.health_account_enforcement_audit from public,anon,authenticated;
grant select on public.health_account_enforcements,public.health_account_enforcement_audit to authenticated;

-- Must not call is_health_admin(): it depends on this predicate below.
create function health_private.health_account_usable()
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null and not exists(
  select 1 from public.health_account_enforcements e
  where e.user_id=(select auth.uid())
   and e.enforcement_status in ('suspended','permanently_banned')
 ) $body$;
revoke all on function health_private.health_account_usable() from public,anon;
grant execute on function health_private.health_account_usable() to authenticated;

-- All existing platform-admin RPC gates now reject a suspended admin as well.
create or replace function health_private.is_health_admin()
returns boolean language sql stable security definer set search_path='' as $body$
 select health_private.health_account_usable() and exists(
  select 1 from public.admin_users a where a.user_id=(select auth.uid())
 ) $body$;
revoke all on function health_private.is_health_admin() from public,anon;
grant execute on function health_private.is_health_admin() to authenticated;

create function health_private.is_senior_account_enforcer()
returns boolean language sql stable security definer set search_path='' as $body$
 select health_private.is_health_admin() and exists(
  select 1 from health_private.senior_account_enforcers a
  where a.user_id=(select auth.uid())
 ) $body$;
revoke all on function health_private.is_senior_account_enforcer() from public,anon,authenticated;

create policy health_enforcement_admin_read
 on public.health_account_enforcements for select to authenticated
 using((select health_private.is_health_admin()));
create policy health_enforcement_audit_admin_read
 on public.health_account_enforcement_audit for select to authenticated
 using((select health_private.is_health_admin()));

-- The customer may learn their own current restriction without reading audit,
-- other users' statuses, or their administrator's reason.
create function public.my_health_account_status()
returns text language sql stable security definer set search_path='' as $body$
 select case when (select auth.uid()) is null then 'unauthenticated'
 else coalesce((
  select e.enforcement_status from public.health_account_enforcements e
  where e.user_id=(select auth.uid())
 ),'active') end $body$;
revoke all on function public.my_health_account_status() from public,anon;
grant execute on function public.my_health_account_status() to authenticated;

-- Serialize first and subsequent decisions for one account, including first insert.
create function public.decide_health_account_enforcement(
 p_target_user uuid,p_new_status text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare current_status text; senior boolean;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Platform administrator permission required'; end if;
 if p_target_user is null or p_target_user=(select auth.uid()) then
  raise exception 'A separate registered account is required'; end if;
 if p_new_status is null or p_new_status not in ('active','suspended','permanently_banned') then
  raise exception 'Unsupported enforcement decision'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 15 and 2000 then
  raise exception 'A substantive private reason is required'; end if;
 if not exists(select 1 from auth.users where id=p_target_user) then
  raise exception 'Target user not found'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_target_user::text, 92873));
 select e.enforcement_status into current_status
  from public.health_account_enforcements e where e.user_id=p_target_user for update;
 current_status:=coalesce(current_status,'active');
 if current_status=p_new_status then raise exception 'No change in enforcement status'; end if;
 senior:=health_private.is_senior_account_enforcer();
 if (p_new_status='permanently_banned' or current_status='permanently_banned'
   or exists(select 1 from public.admin_users a where a.user_id=p_target_user)
   or exists(select 1 from health_private.senior_account_enforcers a where a.user_id=p_target_user))
   and not senior then
  raise exception 'Independent senior administrator permission required';
 end if;
 insert into public.health_account_enforcements(user_id,enforcement_status,decided_by,reason,updated_at)
 values(p_target_user,p_new_status,(select auth.uid()),btrim(p_reason),now())
 on conflict(user_id) do update set
 enforcement_status=excluded.enforcement_status,decided_by=excluded.decided_by,
 reason=excluded.reason,updated_at=excluded.updated_at;
 insert into public.health_account_enforcement_audit
  (user_id,actor_id,previous_status,next_status,reason)
 values(p_target_user,(select auth.uid()),current_status,p_new_status,btrim(p_reason));
 if p_new_status<>'active' then
  -- No implicit reactivation of clinic memberships after restoring an account.
  delete from public.vetnow_staff where user_id=p_target_user;
  update public.professional_staff_invitations set revoked_at=now()
   where user_id=p_target_user and accepted_at is null and revoked_at is null;
 end if;
 return true;
end $body$;
revoke all on function public.decide_health_account_enforcement(uuid,text,text) from public,anon;
grant execute on function public.decide_health_account_enforcement(uuid,text,text) to authenticated;

-- Restrictive policies are combined with EVERY existing permissive policy,
-- so authenticated reads/writes are rejected even with a still-valid JWT.
-- Anonymous public directory requests retain their existing published-only rules.
do $policy$
declare item record;
begin
 for item in select n.nspname,c.relname
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r' and c.relrowsecurity
 loop
  execute pg_catalog.format(
   'create policy health_account_active_gate on %I.%I as restrictive for all to authenticated using ((select health_private.health_account_usable())) with check ((select health_private.health_account_usable()))',
    item.nspname,item.relname);
 end loop;
end $policy$;

-- Guard definer-RPC writes that bypass table RLS. Service-role batch migrations
-- have no auth.uid() and remain unaffected. Do not silently revoke Auth tokens.
create function health_private.reject_enforced_account_mutation()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if (select auth.uid()) is not null and not health_private.health_account_usable()
 then raise exception 'Account restricted; platform write access denied'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $body$;
revoke all on function health_private.reject_enforced_account_mutation() from public,anon,authenticated;
do $triggers$
declare item record;
begin
 for item in select n.nspname,c.relname
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r' and c.relrowsecurity
 loop
  execute pg_catalog.format(
   'create trigger health_account_write_gate before insert or update or delete on %I.%I for each row execute function health_private.reject_enforced_account_mutation()',
   item.nspname,item.relname);
 end loop;
end $triggers$;

comment on table public.health_account_enforcements is
 'QA account enforcement. Server-side Postgres denial on existing JWTs; Auth token/session revocation and signed Storage URLs need separate verified integration.';
comment on table health_private.senior_account_enforcers is
 'Restricted empty-by-default list; only trusted out-of-band admin provisioning may enable permanent bans.';
