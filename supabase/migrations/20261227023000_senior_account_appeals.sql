-- Directive B-05: restricted-account appeals are separate from restoration.
-- A still-valid signed-in suspended or banned account may submit an appeal
-- without gaining access to any private platform table or clinical operation.
create table health_private.health_account_appeals (
 id uuid primary key default extensions.gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 appealed_status text not null check(appealed_status in ('suspended','permanently_banned')),
 reason text not null check(char_length(btrim(reason)) between 30 and 2000),
 status text not null default 'pending' check(status in ('pending','accepted_for_review','rejected')),
 submitted_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 review_note text,
 check((status='pending' and reviewed_by is null and reviewed_at is null)
  or (status<>'pending' and reviewed_by is not null and reviewed_at is not null
    and char_length(btrim(review_note)) between 15 and 2000))
);
create unique index health_account_one_pending_appeal
 on health_private.health_account_appeals(user_id) where status='pending';
create index health_account_appeal_queue
 on health_private.health_account_appeals(status,submitted_at desc);
alter table health_private.health_account_appeals enable row level security;
revoke all on health_private.health_account_appeals from public,anon,authenticated;

create table health_private.health_account_appeal_audit (
 id bigint generated always as identity primary key,
 appeal_id uuid not null references health_private.health_account_appeals(id) on delete restrict,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check(decision in ('accepted_for_review','rejected')),
 reason text not null check(char_length(btrim(reason)) between 15 and 2000),
 decided_at timestamptz not null default now()
);
alter table health_private.health_account_appeal_audit enable row level security;
revoke all on health_private.health_account_appeal_audit from public,anon,authenticated;

create function public.submit_health_account_appeal(p_reason text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare state text;id uuid;actor uuid:=(select auth.uid());
begin
 if actor is null then raise exception 'Authenticated account required';end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 30 and 2000
 then raise exception 'Appeal reason must be 30 to 2000 characters';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,12884));
 select e.enforcement_status into state
 from public.health_account_enforcements e where e.user_id=actor;
 if state not in ('suspended','permanently_banned') or state is null
 then raise exception 'No current restriction eligible for appeal';end if;
 if exists(select 1 from health_private.health_account_appeals a
    where a.user_id=actor and a.status='pending')
 then raise exception 'A pending appeal is already under independent review';end if;
 if exists(select 1 from health_private.health_account_appeals a
    where a.user_id=actor and a.submitted_at>now()-interval '14 days')
 then raise exception 'Appeal cooldown active; contact support for urgent care continuity';end if;
 insert into health_private.health_account_appeals(user_id,appealed_status,reason)
 values(actor,state,btrim(p_reason)) returning health_private.health_account_appeals.id into id;
 return id;
end $body$;
revoke all on function public.submit_health_account_appeal(text) from public,anon;
grant execute on function public.submit_health_account_appeal(text) to authenticated;

create function public.my_health_account_appeals()
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;
begin
 if (select auth.uid()) is null then raise exception 'Authenticated account required';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'appeal_id',a.id,'appealed_status',a.appealed_status,'status',a.status,
 'submitted_at',a.submitted_at,'reviewed_at',a.reviewed_at)
 order by a.submitted_at desc),'[]'::jsonb) into rows
 from (select * from health_private.health_account_appeals
       where user_id=(select auth.uid()) order by submitted_at desc limit 20) a;
 return rows;
end $body$;
revoke all on function public.my_health_account_appeals() from public,anon;
grant execute on function public.my_health_account_appeals() to authenticated;

create function public.admin_health_account_appeals(p_status text default 'pending',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;total_count integer;
begin
 if (select auth.uid()) is null or not health_private.is_senior_account_enforcer()
 then raise exception 'Senior account reviewer required';end if;
 if coalesce(p_status,'') not in ('','pending','accepted_for_review','rejected')
   or p_offset is null or p_offset<0 or p_offset>10000
 then raise exception 'Invalid appeal review filter';end if;
 select count(*) into total_count from health_private.health_account_appeals a
 where coalesce(p_status,'')='' or a.status=p_status;
 select coalesce(jsonb_agg(jsonb_build_object(
 'appeal_id',a.id,'account_id',a.user_id,'appealed_status',a.appealed_status,
 'reason',a.reason,'status',a.status,'submitted_at',a.submitted_at,
 'reviewed_by',a.reviewed_by,'reviewed_at',a.reviewed_at,'review_note',a.review_note
 ) order by a.submitted_at desc),'[]'::jsonb) into rows
 from (select * from health_private.health_account_appeals
       where coalesce(p_status,'')='' or status=p_status
       order by submitted_at desc,id desc limit 20 offset p_offset) a;
 return jsonb_build_object('total',total_count,'page_size',20,'offset',p_offset,'appeals',rows);
end $body$;
revoke all on function public.admin_health_account_appeals(text,integer) from public,anon;
grant execute on function public.admin_health_account_appeals(text,integer) to authenticated;

create function public.review_health_account_appeal(p_appeal uuid,p_decision text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare requested health_private.health_account_appeals%rowtype;
begin
 if (select auth.uid()) is null or not health_private.is_senior_account_enforcer()
 then raise exception 'Independent senior administrator required';end if;
 if p_decision not in ('accepted_for_review','rejected')
    or p_note is null or char_length(btrim(p_note)) not between 15 and 2000
 then raise exception 'Documented appeal review decision required';end if;
 select * into requested from health_private.health_account_appeals where id=p_appeal for update;
 if not found or requested.status<>'pending' or requested.user_id=(select auth.uid())
 then raise exception 'Pending independent appeal required';end if;
 update health_private.health_account_appeals
 set status=p_decision,reviewed_by=(select auth.uid()),reviewed_at=now(),review_note=btrim(p_note)
 where id=requested.id;
 insert into health_private.health_account_appeal_audit(appeal_id,reviewer_id,decision,reason)
 values(requested.id,(select auth.uid()),p_decision,btrim(p_note));
 -- No account enforcement modification occurs here. Senior reviewers must
 -- separately use decide_health_account_enforcement() for restoration.
 return true;
end $body$;
revoke all on function public.review_health_account_appeal(uuid,text,text) from public,anon;
grant execute on function public.review_health_account_appeal(uuid,text,text) to authenticated;
comment on function public.review_health_account_appeal(uuid,text,text) is
 'Private independent appeal decision only; cannot restore banned account or clinic permissions. Restoration is a distinct audited senior action.';
