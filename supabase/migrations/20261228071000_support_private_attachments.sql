-- B-09 Support attachment intake. Dedicated private bucket; direct client writes denied.
-- The Edge endpoint validates actual bytes. RLS never purports to sniff signatures.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('vfh-support-private','vfh-support-private',false,5242880,
 array['application/pdf','image/jpeg','image/png']::text[])
on conflict(id) do update set public=false,file_size_limit=5242880,
 allowed_mime_types=excluded.allowed_mime_types;

create table public.health_support_attachments(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 owner_id uuid not null references auth.users(id) on delete restrict,
 submitted_by uuid not null references auth.users(id) on delete restrict,
 request_key uuid not null,
 display_name text not null check(char_length(display_name) between 1 and 120),
 content_type text not null check(content_type in('application/pdf','image/jpeg','image/png')),
 size_bytes integer not null check(size_bytes between 1 and 5242880),
 sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 object_path text not null unique,
 state text not null default 'uploading'
  check(state in('uploading','quarantined','cleared','rejected','failed')),
 scanner_evidence_id text,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint support_attachment_path check(
  object_path like owner_id::text||'/'||ticket_id::text||'/%'
  and object_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\.(pdf|jpg|png)$'),
 constraint support_cleared_requires_evidence check(
  state<>'cleared' or (scanner_evidence_id is not null
   and char_length(btrim(scanner_evidence_id))>=12 and reviewed_at is not null)),
 unique(submitted_by,ticket_id,request_key)
);
create index support_attachments_ticket_state on public.health_support_attachments(ticket_id,state,created_at desc);
create index support_attachments_actor_limit on public.health_support_attachments(submitted_by,created_at desc);
alter table public.health_support_attachments enable row level security;
revoke all on public.health_support_attachments from public,anon,authenticated;
-- No INSERT/SELECT/UPDATE/DELETE is exposed to customer JWTs. A trusted
-- service-role function supplies a scoped, status-redacted list through Edge.

create table health_private.health_support_attachment_audit(
 id bigint generated always as identity primary key,
 attachment_id uuid not null references public.health_support_attachments(id) on delete restrict,
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(action in('reserved','uploaded_quarantined','failed','downloaded','reused')),
 happened_at timestamptz not null default now()
);
create index support_attachment_audit_order on health_private.health_support_attachment_audit(ticket_id,happened_at desc);
alter table health_private.health_support_attachment_audit enable row level security;
revoke all on health_private.health_support_attachment_audit from public,anon,authenticated;

-- Permission check is evaluated with the caller's actual JWT through
-- a separate RLS-scoped client; platform admins without senior grant fail.
create function health_private.health_support_session_current()
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null
 and (select auth.jwt()->>'session_id') ~ '^[a-f0-9-]{36}(p_ticket uuid,p_action text)
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null
  and health_private.health_account_usable()
  and health_private.health_support_session_current()
  and p_action in('list','upload','download')
  and exists(
   select 1 from public.health_support_tickets t
   where t.id=p_ticket
    and (t.owner_id=(select auth.uid())
      or (health_private.is_senior_account_enforcer()))
    and (p_action<>'upload' or t.state<>'closed')
  )
$body$;
revoke all on function public.can_access_health_support_attachment(uuid,text) from public,anon;
grant execute on function public.can_access_health_support_attachment(uuid,text) to authenticated;

-- Service-only function: service actor must first be authenticated as the
-- actual user by Supabase Auth and authorized via the JWT-scoped RPC above.
-- Rechecks current account restrictions + owner/senior privileges to close TOCTOU.
create function public.service_reserve_health_support_attachment(
 p_actor uuid,p_ticket uuid,p_key uuid,p_name text,p_mime text,
 p_bytes integer,p_sha text)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare t public.health_support_tickets%rowtype;
 existing public.health_support_attachments%rowtype;
 a public.health_support_attachments%rowtype;
 suffix text;
begin
 if p_actor is null or p_ticket is null or p_key is null or
 p_mime not in('application/pdf','image/jpeg','image/png') or
 coalesce(p_bytes,0) not between 1 and 5242880 or
 coalesce(p_sha,'') !~ '^[a-f0-9]{64}$' or
 char_length(btrim(coalesce(p_name,''))) not between 1 and 120
 then raise exception 'Invalid attachment input';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||p_ticket::text,485511));
 select * into t from public.health_support_tickets where id=p_ticket for update;
 if not found or t.state='closed' then raise exception 'Support ticket is not open for upload';end if;
 if exists(select 1 from public.health_account_enforcements e
  where e.user_id=p_actor and e.enforcement_status in('suspended','permanently_banned'))
 then raise exception 'Account access restricted';end if;
 if p_actor<>t.owner_id and not (
  exists(select 1 from public.admin_users u where u.user_id=p_actor)
  and exists(select 1 from health_private.senior_account_enforcers x where x.user_id=p_actor)
 ) then raise exception 'Unauthorized support attachment actor';end if;
 select * into existing from public.health_support_attachments
 where ticket_id=p_ticket and submitted_by=p_actor and request_key=p_key for update;
 if found then
  if existing.sha256<>p_sha or existing.size_bytes<>p_bytes or
    existing.content_type<>p_mime then raise exception 'Idempotency key content conflict';end if;
  if existing.state='failed' then
   update public.health_support_attachments set state='uploading',updated_at=now()
    where id=existing.id;
   insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
   values(existing.id,p_ticket,p_actor,'reserved');
   return jsonb_build_object('id',existing.id,'path',existing.object_path,
     'state','uploading','reused',true,'retry_allowed',true);
  end if;
  return jsonb_build_object('id',existing.id,'path',existing.object_path,
   'state',existing.state,'reused',true,'retry_allowed',false);
 end if;
 if (select count(*) from public.health_support_attachments
     where ticket_id=p_ticket and state in('uploading','quarantined','cleared'))>=10
 then raise exception 'Maximum ten attachments per ticket';end if;
 if (select count(*) from public.health_support_attachments
     where submitted_by=p_actor and created_at>now()-interval '1 hour')>=15
 then raise exception 'Attachment upload rate limit exceeded';end if;
 suffix:=case p_mime when 'application/pdf' then 'pdf'
   when 'image/jpeg' then 'jpg' else 'png' end;
 insert into public.health_support_attachments
 (ticket_id,owner_id,submitted_by,request_key,display_name,content_type,size_bytes,sha256,object_path)
 values(p_ticket,t.owner_id,p_actor,p_key,btrim(p_name),p_mime,p_bytes,p_sha,
        t.owner_id::text||'/'||p_ticket::text||'/'||pg_catalog.gen_random_uuid()::text||'.'||suffix)
 returning * into a;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,p_ticket,p_actor,'reserved');
 return jsonb_build_object('id',a.id,'path',a.object_path,'state',a.state,'reused',false);
end $body$;
revoke all on function public.service_reserve_health_support_attachment(uuid,uuid,uuid,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.service_reserve_health_support_attachment(uuid,uuid,uuid,text,text,integer,text) to service_role;

create function public.service_finish_health_support_attachment(p_id uuid,p_actor uuid,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.health_support_attachments%rowtype;
begin
 select * into a from public.health_support_attachments where id=p_id for update;
 if not found or a.submitted_by<>p_actor then raise exception 'Attachment not reserved by actor';end if;
 if a.state<>'uploading' then raise exception 'Attachment already finalized';end if;
 update public.health_support_attachments
 set state=case when p_success then 'quarantined' else 'failed' end,updated_at=now()
 where id=p_id;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,a.ticket_id,p_actor,case when p_success then 'uploaded_quarantined' else 'failed' end);
 return true;
end $body$;
revoke all on function public.service_finish_health_support_attachment(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.service_finish_health_support_attachment(uuid,uuid,boolean) to service_role;

create function public.service_audit_health_support_download(p_id uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.health_support_attachments%rowtype;
begin
 select * into a from public.health_support_attachments where id=p_id and state='cleared';
 if not found then raise exception 'Attachment not cleared';end if;
 if exists(select 1 from public.health_account_enforcements e where e.user_id=p_actor
    and e.enforcement_status in('suspended','permanently_banned'))
 then raise exception 'Account restricted';end if;
 if a.owner_id<>p_actor and not (
  exists(select 1 from public.admin_users u where u.user_id=p_actor)
  and exists(select 1 from health_private.senior_account_enforcers x where x.user_id=p_actor))
 then raise exception 'Attachment access denied';end if;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,a.ticket_id,p_actor,'downloaded');
 return true;
end $body$;
revoke all on function public.service_audit_health_support_download(uuid,uuid) from public,anon,authenticated;
grant execute on function public.service_audit_health_support_download(uuid,uuid) to service_role;

-- Opportunistic stale-upload cleanup. The trusted Edge endpoint must
-- remove returned private objects before accepting a new request.
create function public.service_expire_stale_support_attachments(p_actor uuid,p_ticket uuid)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare t public.health_support_tickets%rowtype;expired jsonb;
begin
 select * into t from public.health_support_tickets where id=p_ticket;
 if not found or (p_actor<>t.owner_id and not (
  exists(select 1 from public.admin_users a where a.user_id=p_actor)
  and exists(select 1 from health_private.senior_account_enforcers s where s.user_id=p_actor)))
 then raise exception 'Attachment cleanup not allowed';end if;
 with stale as (
  update public.health_support_attachments
  set state='failed',updated_at=now()
  where ticket_id=p_ticket and state='uploading'
  and created_at<now()-interval '20 minutes'
  returning id,object_path
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',object_path)),'[]'::jsonb)
 into expired from stale;
 return expired;
end $body$;
revoke all on function public.service_expire_stale_support_attachments(uuid,uuid) from public,anon,authenticated;
grant execute on function public.service_expire_stale_support_attachments(uuid,uuid) to service_role;

-- No direct authenticated Storage policies for the dedicated bucket.
-- A secret-key server processes upload/download following authentication,
-- signature verification and current permission checks. No signed links.
comment on table public.health_support_attachments is
 'Private support evidence. Trusted-byte verified at Edge, always quarantined until independent malware screening; direct client Storage access forbidden.';

 and exists(select 1 from auth.sessions s
  where s.id::text=(select auth.jwt()->>'session_id')
    and s.user_id=(select auth.uid()))
$body$;
revoke all on function health_private.health_support_session_current() from public,anon,authenticated;

create function public.can_access_health_support_attachment(p_ticket uuid,p_action text)
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null
  and health_private.health_account_usable()
  and p_action in('list','upload','download')
  and exists(
   select 1 from public.health_support_tickets t
   where t.id=p_ticket
    and (t.owner_id=(select auth.uid())
      or (health_private.is_senior_account_enforcer()))
    and (p_action<>'upload' or t.state<>'closed')
  )
$body$;
revoke all on function public.can_access_health_support_attachment(uuid,text) from public,anon;
grant execute on function public.can_access_health_support_attachment(uuid,text) to authenticated;

-- Service-only function: service actor must first be authenticated as the
-- actual user by Supabase Auth and authorized via the JWT-scoped RPC above.
-- Rechecks current account restrictions + owner/senior privileges to close TOCTOU.
create function public.service_reserve_health_support_attachment(
 p_actor uuid,p_ticket uuid,p_key uuid,p_name text,p_mime text,
 p_bytes integer,p_sha text)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare t public.health_support_tickets%rowtype;
 existing public.health_support_attachments%rowtype;
 a public.health_support_attachments%rowtype;
 suffix text;
begin
 if p_actor is null or p_ticket is null or p_key is null or
 p_mime not in('application/pdf','image/jpeg','image/png') or
 coalesce(p_bytes,0) not between 1 and 5242880 or
 coalesce(p_sha,'') !~ '^[a-f0-9]{64}$' or
 char_length(btrim(coalesce(p_name,''))) not between 1 and 120
 then raise exception 'Invalid attachment input';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||p_ticket::text,485511));
 select * into t from public.health_support_tickets where id=p_ticket for update;
 if not found or t.state='closed' then raise exception 'Support ticket is not open for upload';end if;
 if exists(select 1 from public.health_account_enforcements e
  where e.user_id=p_actor and e.enforcement_status in('suspended','permanently_banned'))
 then raise exception 'Account access restricted';end if;
 if p_actor<>t.owner_id and not (
  exists(select 1 from public.admin_users u where u.user_id=p_actor)
  and exists(select 1 from health_private.senior_account_enforcers x where x.user_id=p_actor)
 ) then raise exception 'Unauthorized support attachment actor';end if;
 select * into existing from public.health_support_attachments
 where ticket_id=p_ticket and submitted_by=p_actor and request_key=p_key for update;
 if found then
  if existing.sha256<>p_sha or existing.size_bytes<>p_bytes or
    existing.content_type<>p_mime then raise exception 'Idempotency key content conflict';end if;
  return jsonb_build_object('id',existing.id,'path',existing.object_path,
   'state',existing.state,'reused',true);
 end if;
 if (select count(*) from public.health_support_attachments
     where ticket_id=p_ticket and state in('uploading','quarantined','cleared'))>=10
 then raise exception 'Maximum ten attachments per ticket';end if;
 if (select count(*) from public.health_support_attachments
     where submitted_by=p_actor and created_at>now()-interval '1 hour')>=15
 then raise exception 'Attachment upload rate limit exceeded';end if;
 suffix:=case p_mime when 'application/pdf' then 'pdf'
   when 'image/jpeg' then 'jpg' else 'png' end;
 insert into public.health_support_attachments
 (ticket_id,owner_id,submitted_by,request_key,display_name,content_type,size_bytes,sha256,object_path)
 values(p_ticket,t.owner_id,p_actor,p_key,btrim(p_name),p_mime,p_bytes,p_sha,
        t.owner_id::text||'/'||p_ticket::text||'/'||pg_catalog.gen_random_uuid()::text||'.'||suffix)
 returning * into a;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,p_ticket,p_actor,'reserved');
 return jsonb_build_object('id',a.id,'path',a.object_path,'state',a.state,'reused',false);
end $body$;
revoke all on function public.service_reserve_health_support_attachment(uuid,uuid,uuid,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.service_reserve_health_support_attachment(uuid,uuid,uuid,text,text,integer,text) to service_role;

create function public.service_finish_health_support_attachment(p_id uuid,p_actor uuid,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.health_support_attachments%rowtype;
begin
 select * into a from public.health_support_attachments where id=p_id for update;
 if not found or a.submitted_by<>p_actor then raise exception 'Attachment not reserved by actor';end if;
 if a.state<>'uploading' then raise exception 'Attachment already finalized';end if;
 update public.health_support_attachments
 set state=case when p_success then 'quarantined' else 'failed' end,updated_at=now()
 where id=p_id;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,a.ticket_id,p_actor,case when p_success then 'uploaded_quarantined' else 'failed' end);
 return true;
end $body$;
revoke all on function public.service_finish_health_support_attachment(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.service_finish_health_support_attachment(uuid,uuid,boolean) to service_role;

create function public.service_audit_health_support_download(p_id uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.health_support_attachments%rowtype;
begin
 select * into a from public.health_support_attachments where id=p_id and state='cleared';
 if not found then raise exception 'Attachment not cleared';end if;
 if exists(select 1 from public.health_account_enforcements e where e.user_id=p_actor
    and e.enforcement_status in('suspended','permanently_banned'))
 then raise exception 'Account restricted';end if;
 if a.owner_id<>p_actor and not (
  exists(select 1 from public.admin_users u where u.user_id=p_actor)
  and exists(select 1 from health_private.senior_account_enforcers x where x.user_id=p_actor))
 then raise exception 'Attachment access denied';end if;
 insert into health_private.health_support_attachment_audit(attachment_id,ticket_id,actor_id,action)
 values(a.id,a.ticket_id,p_actor,'downloaded');
 return true;
end $body$;
revoke all on function public.service_audit_health_support_download(uuid,uuid) from public,anon,authenticated;
grant execute on function public.service_audit_health_support_download(uuid,uuid) to service_role;

-- No direct authenticated Storage policies for the dedicated bucket.
-- A secret-key server processes upload/download following authentication,
-- signature verification and current permission checks. No signed links.
comment on table public.health_support_attachments is
 'Private support evidence. Trusted-byte verified at Edge, always quarantined until independent malware screening; direct client Storage access forbidden.';
