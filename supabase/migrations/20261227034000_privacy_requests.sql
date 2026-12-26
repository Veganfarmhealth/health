-- B-07 Privacy Requests Stage 1: genuine request and independent review lifecycle.
-- Requests never delete account or medical records automatically.
create table public.health_privacy_requests (
 id uuid primary key default pg_catalog.gen_random_uuid(),
 reference text not null unique,
 owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
 request_kind text not null check(request_kind in('data_access','data_correction','account_deletion')),
 details text not null check(char_length(btrim(details)) between 20 and 3000),
 state text not null default 'pending' check(state in('pending','reviewing','approved','rejected','completed','cancelled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 decided_by uuid references auth.users(id),
 decided_at timestamptz,
 decision_note text,
 completed_at timestamptz,
 cancelled_at timestamptz,
 check((state in('approved','rejected','completed'))=(decided_by is not null)),
 check((state in('approved','rejected','completed'))=(decided_at is not null)),
 check((state='completed')=(completed_at is not null)),
 check((state='cancelled')=(cancelled_at is not null)),
 check(decision_note is null or char_length(btrim(decision_note)) between 15 and 2000)
);
create index health_privacy_owner_history on public.health_privacy_requests(owner_id,created_at desc);
create index health_privacy_review_queue on public.health_privacy_requests(state,created_at desc);
alter table public.health_privacy_requests enable row level security;
revoke all on public.health_privacy_requests from public,anon,authenticated;
grant select on public.health_privacy_requests to authenticated;
create policy health_privacy_owner_read on public.health_privacy_requests for select to authenticated
 using(owner_id=(select auth.uid()) and (select health_private.health_account_usable()));
create policy health_privacy_admin_read on public.health_privacy_requests for select to authenticated
 using((select health_private.is_health_admin()));

create table health_private.health_privacy_audit(
 id bigint generated always as identity primary key,
 request_id uuid not null references public.health_privacy_requests(id) on delete restrict,
 actor_id uuid not null references auth.users(id),
 action text not null check(action in('submitted','reviewing','approved','rejected','completed','cancelled')),
 previous_state text,
 next_state text not null,
 occurred_at timestamptz not null default now()
);
alter table health_private.health_privacy_audit enable row level security;
revoke all on health_private.health_privacy_audit from public,anon,authenticated;

create function public.create_health_privacy_request(p_kind text,p_details text)
returns text language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid());id uuid;ref text;
begin
 if actor is null or not health_private.health_account_usable() then raise exception 'Active authenticated user required';end if;
 if p_kind not in('data_access','data_correction','account_deletion') or
 char_length(btrim(coalesce(p_details,''))) not between 20 and 3000 then
 raise exception 'Request category and valid details required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,77321));
 if exists(select 1 from public.health_privacy_requests
  where owner_id=actor and request_kind=p_kind and state in('pending','reviewing','approved'))
 then raise exception 'An open request of this type already exists';end if;
 if (select count(*) from public.health_privacy_requests
  where owner_id=actor and created_at>now()-interval '1 day')>=3
 then raise exception 'Daily privacy request limit reached; contact support';end if;
 id:=pg_catalog.gen_random_uuid();ref:='VFH-P-'||upper(substr(replace(id::text,'-',''),1,12));
 insert into public.health_privacy_requests(id,reference,owner_id,request_kind,details)
 values(id,ref,actor,p_kind,btrim(p_details));
 insert into health_private.health_privacy_audit(request_id,actor_id,action,next_state)
 values(id,actor,'submitted','pending');
 return ref;
end $body$;
revoke all on function public.create_health_privacy_request(text,text) from public,anon;
grant execute on function public.create_health_privacy_request(text,text) to authenticated;

create function public.cancel_health_privacy_request(p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid());previous text;
begin
 if actor is null or not health_private.health_account_usable() then raise exception 'Active authenticated user required';end if;
 select state into previous from public.health_privacy_requests
 where id=p_request and owner_id=actor for update;
 if not found or previous not in('pending','reviewing') then raise exception 'Request cannot be cancelled';end if;
 update public.health_privacy_requests set state='cancelled',cancelled_at=now(),updated_at=now() where id=p_request;
 insert into health_private.health_privacy_audit(request_id,actor_id,action,previous_state,next_state)
 values(p_request,actor,'cancelled',previous,'cancelled');
 return true;
end $body$;
revoke all on function public.cancel_health_privacy_request(uuid) from public,anon;
grant execute on function public.cancel_health_privacy_request(uuid) to authenticated;

create function public.admin_health_privacy_queue(p_state text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;total integer;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Active platform administrator required';end if;
 if coalesce(p_state,'') not in('','pending','reviewing','approved','rejected','completed','cancelled')
 or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Unsupported request filter';end if;
 select count(*) into total from public.health_privacy_requests where coalesce(p_state,'')='' or state=p_state;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',p.id,'reference',p.reference,'owner_id',p.owner_id,
  'kind',p.request_kind,'details',p.details,'state',p.state,'created_at',p.created_at,
  'updated_at',p.updated_at,'decision_note',p.decision_note,'completed_at',p.completed_at)
  order by p.created_at desc),'[]'::jsonb) into rows
 from (select * from public.health_privacy_requests
 where coalesce(p_state,'')='' or state=p_state
 order by created_at desc,id desc limit 20 offset p_offset) p;
 return jsonb_build_object('total',total,'requests',rows,'page_size',20,'offset',p_offset);
end $body$;
revoke all on function public.admin_health_privacy_queue(text,integer) from public,anon;
grant execute on function public.admin_health_privacy_queue(text,integer) to authenticated;

create function public.admin_decide_health_privacy_request(
 p_request uuid,p_decision text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid());original public.health_privacy_requests%rowtype;
begin
 if actor is null or not health_private.is_health_admin() then raise exception 'Administrator required';end if;
 if p_decision not in('reviewing','approved','rejected','completed')
 or char_length(btrim(coalesce(p_reason,''))) not between 15 and 2000
 then raise exception 'Documented privacy review required';end if;
 select * into original from public.health_privacy_requests where id=p_request for update;
 if not found or original.owner_id=actor then raise exception 'Independent request reviewer required';end if;
 if not ((original.state='pending' and p_decision in('reviewing','rejected'))
  or (original.state='reviewing' and p_decision in('approved','rejected'))
  or (original.state='approved' and p_decision='completed'))
 then raise exception 'Unsupported privacy request transition';end if;
 -- A completed record documents processing, not data deletion.
 -- For deletion requests this workflow cannot itself mark processing complete:
 -- external retention and identity review are mandatory.
 if p_decision='completed' and original.request_kind='account_deletion' then
 raise exception 'Account deletion completion requires independent retention execution process';end if;
 update public.health_privacy_requests
 set state=p_decision,updated_at=now(),
 decided_by=case when p_decision='reviewing' then null else actor end,
 decided_at=case when p_decision='reviewing' then null else now() end,
 decision_note=btrim(p_reason),
 completed_at=case when p_decision='completed' then now() else null end
 where id=p_request;
 insert into health_private.health_privacy_audit(request_id,actor_id,action,previous_state,next_state)
 values(p_request,actor,p_decision,original.state,p_decision);
 return true;
end $body$;
revoke all on function public.admin_decide_health_privacy_request(uuid,text,text) from public,anon;
grant execute on function public.admin_decide_health_privacy_request(uuid,text,text) to authenticated;

-- New public tables need explicit post-enforcement active-account gate.
create policy health_account_active_gate on public.health_privacy_requests
 as restrictive for all to authenticated
 using((select health_private.health_account_usable()))
 with check((select health_private.health_account_usable()));
create trigger health_account_write_gate before insert or update or delete
 on public.health_privacy_requests for each row
 execute function health_private.reject_enforced_account_mutation();

comment on table public.health_privacy_requests is
 'Private intake and reviewed request states only. Account deletion and medical data retention processing are NOT automated. No user data export is generated by this stage.';
