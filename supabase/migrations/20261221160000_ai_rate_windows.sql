-- Feature 14: authenticated durable AI request abuse controls.
-- Only operates on disposable QA until separately approved for production.
-- The table is never exposed to clients. No symptom, patient or IP data is stored.
create table public.vfh_ai_rate_windows (
 user_id uuid not null references auth.users(id) on delete cascade,
 window_kind text not null check (window_kind in ('ten_minute','utc_day')),
 window_start timestamptz not null,
 used integer not null check (used between 1 and 1000),
 primary key(user_id,window_kind,window_start)
);
alter table public.vfh_ai_rate_windows enable row level security;
revoke all on public.vfh_ai_rate_windows from public,anon,authenticated;

create function public.vfh_ai_consume_quota()
returns boolean language plpgsql security definer set search_path='' as $$
declare
 uid uuid := (select auth.uid());
 ten_start timestamptz := pg_catalog.to_timestamp(
   pg_catalog.floor(pg_catalog.extract(epoch from now()) / 600) * 600);
 day_start timestamptz := (pg_catalog.date_trunc('day',now() at time zone 'UTC') at time zone 'UTC');
 counter integer;
begin
 if uid is null then raise exception 'Authenticated user required'; end if;
 -- The quota is fixed server-side, not a caller-controlled argument.
 insert into public.vfh_ai_rate_windows(user_id,window_kind,window_start,used)
 values(uid,'ten_minute',ten_start,1)
 on conflict(user_id,window_kind,window_start) do update
 set used=public.vfh_ai_rate_windows.used+1
 where public.vfh_ai_rate_windows.used < 8
 returning used into counter;
 if counter is null then raise exception 'AI request quota exceeded'; end if;
 counter := null;
 insert into public.vfh_ai_rate_windows(user_id,window_kind,window_start,used)
 values(uid,'utc_day',day_start,1)
 on conflict(user_id,window_kind,window_start) do update
 set used=public.vfh_ai_rate_windows.used+1
 where public.vfh_ai_rate_windows.used < 30
 returning used into counter;
 if counter is null then raise exception 'AI request quota exceeded'; end if;
 -- Clean only this user's expired aggregate counters. No medical information stored.
 delete from public.vfh_ai_rate_windows
 where user_id=uid and window_start < now()-interval '2 days';
 return true;
end $$;
revoke all on function public.vfh_ai_consume_quota() from public,anon;
grant execute on function public.vfh_ai_consume_quota() to authenticated;
