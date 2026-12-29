-- B-10 evidence quarantine: secure metadata lifecycle for a trusted byte-inspection Edge service.
-- Private Storage stays unavailable to browser JWTs. No signed URL, download, or
-- unreviewed release of evidence is authorized by this migration.
alter table public.vfh_rescue_evidence
 add column request_key uuid,
 add column sha256 text,
 add column state text not null default 'quarantined'
  check(state in ('uploading','quarantined','failed','rejected','cleared')),
 add column scanner_evidence_id text,
 add column reviewed_at timestamptz,
 add column updated_at timestamptz not null default now(),
 add constraint vfh_rescue_evidence_sha_check
  check(sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
 add constraint vfh_rescue_evidence_clearance_check
  check(state <> 'cleared' or (scanner_evidence_id is not null
   and length(btrim(scanner_evidence_id)) >= 12 and reviewed_at is not null));

create unique index vfh_rescue_evidence_retry
 on public.vfh_rescue_evidence(uploaded_by,emergency_id,request_key)
 where request_key is not null;
create index vfh_rescue_evidence_case_created
 on public.vfh_rescue_evidence(emergency_id,recorded_at desc);

create table health_private.vfh_rescue_evidence_audit(
 id bigint generated always as identity primary key,
 evidence_id uuid not null references public.vfh_rescue_evidence(id) on delete restrict,
 emergency_id uuid not null references public.vfh_rescue_emergency_requests(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(action in ('reserved','quarantined','failed','reused','denied_download')),
 occurred_at timestamptz not null default now()
);
create index vfh_rescue_evidence_audit_case
 on health_private.vfh_rescue_evidence_audit(emergency_id,occurred_at desc);
alter table health_private.vfh_rescue_evidence_audit enable row level security;
revoke all on health_private.vfh_rescue_evidence_audit from public,anon,authenticated;

-- Every request checks the live auth.sessions identity, current enforcement
-- state and the case's CURRENT coordinator, not a stale JWT role or case ID.
create function public.can_access_vfh_rescue_evidence(p_emergency uuid,p_action text)
returns boolean language sql stable security definer set search_path='' as $body$
 select p_emergency is not null and p_action in ('list','upload','download')
 and (select auth.uid()) is not null
 and health_private.health_account_usable()
 and health_private.health_support_session_current()
 and exists(
  select 1 from public.vfh_rescue_emergency_requests e
  where e.id=p_emergency
   and (health_private.is_health_admin() or
    (e.coordinator_id=(select auth.uid()) and exists (
     select 1 from public.rescue_animal_registry r
      where r.id=e.rescue_id
      and coalesce(r.owner_user_id,r.registered_by)=(select auth.uid())
    )))
   and (p_action<>'upload' or e.state in ('requested','assigned','accepted'))
 )
$body$;
revoke all on function public.can_access_vfh_rescue_evidence(uuid,text) from public,anon;
grant execute on function public.can_access_vfh_rescue_evidence(uuid,text) to authenticated;

-- Service role only. Edge first authorizes a real caller JWT independently.
-- This function revalidates case ownership/administration while reserving.
create function public.service_reserve_vfh_rescue_evidence(
 p_actor uuid,p_emergency uuid,p_key uuid,p_mime text,p_bytes integer,
 p_sha text,p_description text)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;
 existing public.vfh_rescue_evidence%rowtype;
 reserved public.vfh_rescue_evidence%rowtype;
 suffix text;
begin
 if p_actor is null or p_emergency is null or p_key is null
  or p_mime not in ('application/pdf','image/jpeg','image/png')
  or coalesce(p_bytes,0) not between 1 and 5242880
  or coalesce(p_sha,'') !~ '^[a-f0-9]{64}$'
  or length(btrim(coalesce(p_description,''))) not between 8 and 250
 then raise exception 'Invalid evidence details';end if;
 perform pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended(p_emergency::text || p_actor::text, 483019));
 select * into e from public.vfh_rescue_emergency_requests
  where id=p_emergency for update;
 if not found or e.state not in ('requested','assigned','accepted')
 then raise exception 'Active rescue case required';end if;
 if exists(select 1 from public.health_account_enforcements a
  where a.user_id=p_actor and a.enforcement_status in('suspended','permanently_banned'))
 then raise exception 'Account is restricted';end if;
 if not (exists(select 1 from public.admin_users u where u.user_id=p_actor)
  or (e.coordinator_id=p_actor and exists(
    select 1 from public.rescue_animal_registry r
    where r.id=e.rescue_id and coalesce(r.owner_user_id,r.registered_by)=p_actor)))
 then raise exception 'Current rescue coordinator or administrator required';end if;
 select * into existing from public.vfh_rescue_evidence
  where emergency_id=p_emergency and uploaded_by=p_actor
  and request_key=p_key for update;
 if found then
  if existing.sha256 is distinct from p_sha or existing.size_bytes<>p_bytes
   or existing.content_type<>p_mime or existing.description<>btrim(p_description)
  then raise exception 'Retry key content mismatch';end if;
  insert into health_private.vfh_rescue_evidence_audit
   (evidence_id,emergency_id,actor_id,action)
   values(existing.id,p_emergency,p_actor,'reused');
  return pg_catalog.jsonb_build_object('id',existing.id,'path',existing.storage_path,
   'state',existing.state,'reused',true);
 end if;
 if (select count(*) from public.vfh_rescue_evidence
  where emergency_id=p_emergency and state in ('uploading','quarantined','cleared'))>=8
 then raise exception 'Case evidence limit exceeded';end if;
 if (select count(*) from public.vfh_rescue_evidence
  where uploaded_by=p_actor and recorded_at>now()-interval '1 hour')>=15
 then raise exception 'Evidence upload rate limit exceeded';end if;
 suffix:=case p_mime when 'application/pdf' then 'pdf'
  when 'image/jpeg' then 'jpg' else 'png' end;
 insert into public.vfh_rescue_evidence
  (emergency_id,uploaded_by,storage_path,content_type,size_bytes,
   description,request_key,sha256,state)
 values(p_emergency,p_actor,
  p_emergency::text||'/'||pg_catalog.gen_random_uuid()::text||'.'||suffix,
  p_mime,p_bytes,btrim(p_description),p_key,p_sha,'uploading')
 returning * into reserved;
 insert into health_private.vfh_rescue_evidence_audit
  (evidence_id,emergency_id,actor_id,action)
  values(reserved.id,p_emergency,p_actor,'reserved');
 return pg_catalog.jsonb_build_object('id',reserved.id,'path',reserved.storage_path,
  'state',reserved.state,'reused',false);
end $body$;
revoke all on function public.service_reserve_vfh_rescue_evidence(uuid,uuid,uuid,text,integer,text,text)
 from public,anon,authenticated;
grant execute on function public.service_reserve_vfh_rescue_evidence(uuid,uuid,uuid,text,integer,text,text)
 to service_role;

create function public.service_finish_vfh_rescue_evidence(
 p_id uuid,p_actor uuid,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
declare evidence public.vfh_rescue_evidence%rowtype;
begin
 select * into evidence from public.vfh_rescue_evidence where id=p_id for update;
 if not found or evidence.uploaded_by<>p_actor or evidence.state<>'uploading'
 then raise exception 'Active evidence reservation required';end if;
 update public.vfh_rescue_evidence
  set state=case when p_success then 'quarantined' else 'failed' end,
      updated_at=now() where id=p_id;
 insert into health_private.vfh_rescue_evidence_audit
  (evidence_id,emergency_id,actor_id,action)
 values(evidence.id,evidence.emergency_id,p_actor,
   case when p_success then 'quarantined' else 'failed' end);
 return true;
end $body$;
revoke all on function public.service_finish_vfh_rescue_evidence(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.service_finish_vfh_rescue_evidence(uuid,uuid,boolean)
 to service_role;

-- This release does not establish a malware-review process. No function moves
-- files to 'cleared'. Downloads remain disabled even for privileged users.
-- No INSERT / SELECT / UPDATE / DELETE policies are granted on storage.objects
-- for vfh-rescue-evidence-private; service-role Edge code is the only uploader.
comment on table public.vfh_rescue_evidence is
 'Quarantined rescue evidence metadata. Trusted bytes inspection only; all downloads disabled pending independent safety certification.';
