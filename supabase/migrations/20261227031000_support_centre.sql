-- B-07 Support Centre: owner-scoped tickets, serialized writes and private audit.
-- Medical records and enforcement decisions are never modified by support.
create table public.health_support_tickets(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 reference text unique not null,
 owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
 category text not null check(category in('account','appointment','professional','technical','accessibility','billing','other')),
 subject text not null check(char_length(btrim(subject)) between 8 and 160),
 description text not null check(char_length(btrim(description)) between 20 and 4000),
 state text not null default 'open' check(state in('open','pending','resolved','closed')),
 assigned_to uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 closed_at timestamptz,
 check((state='closed')=(closed_at is not null))
);
create index health_support_owner_history on public.health_support_tickets(owner_id,created_at desc);
create index health_support_admin_queue on public.health_support_tickets(state,updated_at desc);
alter table public.health_support_tickets enable row level security;
revoke all on public.health_support_tickets from public,anon,authenticated;
grant select on public.health_support_tickets to authenticated;
create policy support_ticket_owner_read on public.health_support_tickets for select to authenticated
 using(owner_id=(select auth.uid()) and (select health_private.health_account_usable()));
create policy support_ticket_admin_read on public.health_support_tickets for select to authenticated
 using((select health_private.is_health_admin()));

create table public.health_support_messages(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 author_id uuid not null references auth.users(id) on delete restrict,
 author_kind text not null check(author_kind in('customer','staff')),
 message text not null check(char_length(btrim(message)) between 2 and 4000),
 created_at timestamptz not null default now()
);
create index support_messages_timeline on public.health_support_messages(ticket_id,created_at,id);
alter table public.health_support_messages enable row level security;
revoke all on public.health_support_messages from public,anon,authenticated;
grant select on public.health_support_messages to authenticated;
create policy support_messages_owner_read on public.health_support_messages for select to authenticated
 using((select health_private.health_account_usable()) and exists(
  select 1 from public.health_support_tickets t where t.id=ticket_id and t.owner_id=(select auth.uid())));
create policy support_messages_admin_read on public.health_support_messages for select to authenticated
 using((select health_private.is_health_admin()));

create table health_private.health_support_notes(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 author_id uuid not null references auth.users(id) on delete restrict,
 note text not null check(char_length(btrim(note)) between 5 and 2000),
 created_at timestamptz not null default now()
);
alter table health_private.health_support_notes enable row level security;
revoke all on health_private.health_support_notes from public,anon,authenticated;

create table health_private.health_support_audit(
 id bigint generated always as identity primary key,
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(action in('created','customer_replied','staff_replied','state_changed','assigned','private_note')),
 previous_state text,
 next_state text,
 recorded_at timestamptz not null default now()
);
create index support_audit_ticket_order on health_private.health_support_audit(ticket_id,recorded_at desc);
alter table health_private.health_support_audit enable row level security;
revoke all on health_private.health_support_audit from public,anon,authenticated;

create table health_private.health_support_idempotency(
 owner_id uuid not null references auth.users(id) on delete restrict,
 request_key uuid not null,
 ticket_id uuid not null references public.health_support_tickets(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(owner_id,request_key)
);
alter table health_private.health_support_idempotency enable row level security;
revoke all on health_private.health_support_idempotency from public,anon,authenticated;

create function public.create_health_support_ticket(
 p_category text,p_subject text,p_description text,p_request_key uuid)
returns text language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid()); ticket_id uuid; existing uuid;ref text;
begin
 if actor is null or not health_private.health_account_usable() then raise exception 'Active sign-in required';end if;
 if p_request_key is null or p_category not in('account','appointment','professional','technical','accessibility','billing','other')
 or char_length(btrim(coalesce(p_subject,''))) not between 8 and 160
 or char_length(btrim(coalesce(p_description,''))) not between 20 and 4000
 then raise exception 'Valid support issue and unique request key required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,52710));
 select k.ticket_id into existing from health_private.health_support_idempotency k
 where k.owner_id=actor and k.request_key=p_request_key;
 if existing is not null then
  return (select t.reference from public.health_support_tickets t where t.id=existing);
 end if;
 if (select count(*) from public.health_support_tickets t where t.owner_id=actor
     and t.created_at>now()-interval '1 hour')>=5 then
  raise exception 'Support request rate limit reached. Use email for urgent assistance';end if;
 ticket_id:=pg_catalog.gen_random_uuid();
 ref:='VFH-S-'||upper(substr(replace(ticket_id::text,'-',''),1,12));
 insert into public.health_support_tickets(id,reference,owner_id,category,subject,description)
 values(ticket_id,ref,actor,p_category,btrim(p_subject),btrim(p_description));
 insert into health_private.health_support_idempotency(owner_id,request_key,ticket_id)
 values(actor,p_request_key,ticket_id);
 insert into health_private.health_support_audit(ticket_id,actor_id,action) values(ticket_id,actor,'created');
 return ref;
end $body$;
revoke all on function public.create_health_support_ticket(text,text,text,uuid) from public,anon;
grant execute on function public.create_health_support_ticket(text,text,text,uuid) to authenticated;

create function public.reply_health_support_ticket(p_ticket uuid,p_message text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid()); t public.health_support_tickets%rowtype;staff boolean;
begin
 if actor is null or not health_private.health_account_usable() then raise exception 'Active sign-in required';end if;
 if p_message is null or char_length(btrim(p_message)) not between 2 and 4000 then raise exception 'Invalid reply';end if;
 select * into t from public.health_support_tickets where id=p_ticket for update;
 staff:=health_private.is_health_admin();
 if not found or (t.owner_id<>actor and not staff) or t.state='closed'
 then raise exception 'Ticket unavailable for replies';end if;
 if (select count(*) from public.health_support_messages m where m.author_id=actor
   and m.created_at>now()-interval '1 hour')>=30 then raise exception 'Reply rate limit reached';end if;
 insert into public.health_support_messages(ticket_id,author_id,author_kind,message)
 values(t.id,actor,case when staff and actor<>t.owner_id then 'staff' else 'customer' end,btrim(p_message));
 update public.health_support_tickets set
 state=case when t.state='resolved' then 'open' else t.state end,
 updated_at=now() where id=t.id;
 insert into health_private.health_support_audit(ticket_id,actor_id,action,previous_state,next_state)
 values(t.id,actor,case when staff and actor<>t.owner_id then 'staff_replied' else 'customer_replied' end,
 t.state,case when t.state='resolved' then 'open' else t.state end);
 return true;
end $body$;
revoke all on function public.reply_health_support_ticket(uuid,text) from public,anon;
grant execute on function public.reply_health_support_ticket(uuid,text) to authenticated;

create function public.admin_decide_health_support_ticket(
 p_ticket uuid,p_state text,p_assigned_to uuid,p_private_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid());t public.health_support_tickets%rowtype;
begin
 if actor is null or not health_private.is_health_admin() then raise exception 'Administrator permission required';end if;
 if p_state not in ('open','pending','resolved','closed')
 or p_private_note is null or char_length(btrim(p_private_note)) not between 15 and 2000
 then raise exception 'Valid state and substantive private reason required';end if;
 select * into t from public.health_support_tickets where id=p_ticket for update;
 if not found then raise exception 'Ticket not found';end if;
 if p_assigned_to is not null and not exists(select 1 from public.admin_users a
  where a.user_id=p_assigned_to and not exists(
   select 1 from public.health_account_enforcements e where e.user_id=a.user_id
   and e.enforcement_status<>'active')) then raise exception 'Active authorized staff assignee required';end if;
 update public.health_support_tickets
 set state=p_state,assigned_to=p_assigned_to,updated_at=now(),
 closed_at=case when p_state='closed' then now() else null end where id=p_ticket;
 insert into health_private.health_support_notes(ticket_id,author_id,note)
 values(p_ticket,actor,btrim(p_private_note));
 insert into health_private.health_support_audit(ticket_id,actor_id,action,previous_state,next_state)
 values(p_ticket,actor,'state_changed',t.state,p_state);
 return true;
end $body$;
revoke all on function public.admin_decide_health_support_ticket(uuid,text,uuid,text) from public,anon;
grant execute on function public.admin_decide_health_support_ticket(uuid,text,uuid,text) to authenticated;

create function public.admin_health_support_queue(
 p_state text default '',p_reference text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;count_total integer;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() then raise exception 'Active administrator required';end if;
 if coalesce(p_state,'') not in ('','open','pending','resolved','closed')
 or p_offset is null or p_offset<0 or p_offset>10000 or
 length(btrim(coalesce(p_reference,'')))>40 then raise exception 'Invalid support queue filter';end if;
 select count(*) into count_total from public.health_support_tickets t
 where (coalesce(p_state,'')='' or t.state=p_state) and
 (btrim(coalesce(p_reference,''))='' or t.reference ilike '%'||btrim(p_reference)||'%');
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',t.id,'reference',t.reference,'owner_id',t.owner_id,'category',t.category,
 'subject',t.subject,'state',t.state,'assigned_to',t.assigned_to,
 'created_at',t.created_at,'updated_at',t.updated_at)
 order by t.updated_at desc),'[]'::jsonb) into rows
 from (select * from public.health_support_tickets where
 (coalesce(p_state,'')='' or state=p_state) and
 (btrim(coalesce(p_reference,''))='' or reference ilike '%'||btrim(p_reference)||'%')
 order by updated_at desc,id desc limit 20 offset p_offset) t;
 return jsonb_build_object('total',count_total,'tickets',rows,'offset',p_offset,'page_size',20);
end $body$;
revoke all on function public.admin_health_support_queue(text,text,integer) from public,anon;
grant execute on function public.admin_health_support_queue(text,text,integer) to authenticated;

-- Support messages remain customer/staff-visible; internal notes and audit
-- require a separate administrator-only RPC with no direct table grants.
create function public.admin_health_support_private_history(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare notes jsonb;audit jsonb;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() then raise exception 'Active administrator required';end if;
 select coalesce(jsonb_agg(jsonb_build_object('author_id',n.author_id,'note',n.note,'created_at',n.created_at)
 order by n.created_at),'[]'::jsonb) into notes from health_private.health_support_notes n where n.ticket_id=p_ticket;
 select coalesce(jsonb_agg(jsonb_build_object('actor_id',a.actor_id,'action',a.action,'from',a.previous_state,
 'to',a.next_state,'recorded_at',a.recorded_at) order by a.recorded_at),'[]'::jsonb)
 into audit from health_private.health_support_audit a where a.ticket_id=p_ticket;
 return jsonb_build_object('notes',notes,'audit',audit);
end $body$;
revoke all on function public.admin_health_support_private_history(uuid) from public,anon;
grant execute on function public.admin_health_support_private_history(uuid) to authenticated;

-- New public RLS tables were created after the prior account gate migration:
-- apply the same account restrictions and mutation triggers deliberately.
do $secure$ declare table_name text;
begin
 foreach table_name in array array['health_support_tickets','health_support_messages'] loop
 execute pg_catalog.format('create policy health_account_active_gate on public.%I as restrictive for all to authenticated using((select health_private.health_account_usable())) with check((select health_private.health_account_usable()))',table_name);
 execute pg_catalog.format('create trigger health_account_write_gate before insert or update or delete on public.%I for each row execute function health_private.reject_enforced_account_mutation()',table_name);
 end loop;
end $secure$;
