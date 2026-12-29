-- Feature 16 Stage 1A: clinic-local queue derived from confirmed check-ins and walk-ins.
-- No patient names or medical data in customer-readable queue entries. No estimated wait time.
create table public.clinic_queue_counters (
 clinic_id uuid not null references public.clinics(id),
 queue_date date not null,
 last_number integer not null check(last_number between 1 and 1000000),
 primary key(clinic_id,queue_date)
);
alter table public.clinic_queue_counters enable row level security;
revoke all on public.clinic_queue_counters from public,anon,authenticated;

create table public.clinic_queue_entries (
 id uuid primary key default extensions.gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 queue_date date not null,
 token_number integer not null check(token_number between 1 and 1000000),
 appointment_id uuid unique references public.appointment_requests(id),
 walkin_id uuid unique references public.reception_walkins(id),
 receipt_hash bytea not null unique,
 status text not null default 'waiting' check (status in ('waiting','called','in_consultation','completed','cancelled')),
 emergency_priority boolean not null default false,
 status_version integer not null default 0 check(status_version>=0),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 called_at timestamptz,
 completed_at timestamptz,
 check(num_nonnulls(appointment_id,walkin_id)=1),
 unique(clinic_id,queue_date,token_number)
);
create index clinic_queue_active_idx on public.clinic_queue_entries
(clinic_id,queue_date,emergency_priority desc,token_number)
where status in ('waiting','called','in_consultation');
alter table public.clinic_queue_entries enable row level security;
revoke all on public.clinic_queue_entries from public,anon,authenticated;
grant select on public.clinic_queue_entries to authenticated;
create policy clinic_queue_staff_read on public.clinic_queue_entries for select to authenticated
 using(health_private.can_operate(clinic_id,'appointment'));
create policy clinic_queue_owner_read on public.clinic_queue_entries for select to authenticated
 using(appointment_id is not null and exists(
 select 1 from public.appointment_requests a where a.id=appointment_id and a.user_id=(select auth.uid())));

create table public.clinic_queue_audit (
 id bigint generated always as identity primary key,
 queue_id uuid not null references public.clinic_queue_entries(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('registered','transitioned','priority_changed')),
 previous_status text,
 next_status text,
 happened_at timestamptz not null default now()
);
alter table public.clinic_queue_audit enable row level security;
revoke all on public.clinic_queue_audit from public,anon,authenticated;
grant select on public.clinic_queue_audit to authenticated;
create policy clinic_queue_audit_staff_read on public.clinic_queue_audit for select to authenticated
 using(exists(select 1 from public.clinic_queue_entries q where q.id=queue_id and
 health_private.can_operate(q.clinic_id,'appointment')));

-- Locks the source row, so simultaneous attempts cannot issue duplicate queue entries.
-- Counter UPSERT is atomic for the clinic and local India date.
create function public.register_clinic_queue(p_clinic_id uuid,p_appointment_id uuid,p_walkin_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare row_id uuid; n integer; day_key date := (now() at time zone 'Asia/Kolkata')::date;
 secret text; existing public.clinic_queue_entries%rowtype;
begin
 if auth.uid() is null or not health_private.can_operate(p_clinic_id,'appointment') then
  raise exception 'Authorized clinic reception required';end if;
 if num_nonnulls(p_appointment_id,p_walkin_id)<>1 then raise exception 'Exactly one real arrival source required';end if;
 if p_appointment_id is not null then
  perform 1 from public.appointment_requests a where a.id=p_appointment_id
  and a.clinic_id=p_clinic_id and a.status='confirmed'
  and exists(select 1 from public.reception_checkins r where r.appointment_id=a.id and r.clinic_id=p_clinic_id)
  for update;
  if not found then raise exception 'Confirmed and checked-in appointment required';end if;
  select * into existing from public.clinic_queue_entries q where q.appointment_id=p_appointment_id;
 else
  perform 1 from public.reception_walkins w where w.id=p_walkin_id and w.clinic_id=p_clinic_id
  and w.cancelled_at is null and w.registered_at>=now()-interval '48 hours' for update;
  if not found then raise exception 'Valid same-clinic walk-in required';end if;
  select * into existing from public.clinic_queue_entries q where q.walkin_id=p_walkin_id;
 end if;
 if existing.id is not null then
  return jsonb_build_object('queue_id',existing.id,'token_number',existing.token_number,
   'status',existing.status,'already_registered',true);
 end if;
 insert into public.clinic_queue_counters(clinic_id,queue_date,last_number)
 values(p_clinic_id,day_key,1) on conflict(clinic_id,queue_date) do update
 set last_number=public.clinic_queue_counters.last_number+1
 returning last_number into n;
 secret=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.clinic_queue_entries
 (clinic_id,queue_date,token_number,appointment_id,walkin_id,created_by,receipt_hash)
 values(p_clinic_id,day_key,n,p_appointment_id,p_walkin_id,auth.uid(),
 pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8'))) returning id into row_id;
 insert into public.clinic_queue_audit(queue_id,actor_id,action,next_status)
 values(row_id,auth.uid(),'registered','waiting');
 return jsonb_build_object('queue_id',row_id,'token_number',n,
 'status','waiting','already_registered',false,'receipt','vfh-queue:v1:'||secret);
end $$;
create function public.transition_clinic_queue(p_queue_id uuid,p_next_status text,p_version integer)
returns integer language plpgsql security definer set search_path='' as $$
declare q public.clinic_queue_entries%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into q from public.clinic_queue_entries where id=p_queue_id for update;
 if not found or not health_private.can_operate(q.clinic_id,'appointment') then
  raise exception 'Clinic queue permissions required';end if;
 if p_version is distinct from q.status_version then raise exception 'Stale queue status version';end if;
 if not ((q.status='waiting' and p_next_status in ('called','cancelled')) or
  (q.status='called' and p_next_status in ('in_consultation','waiting','cancelled')) or
  (q.status='in_consultation' and p_next_status in ('completed','cancelled'))) then
  raise exception 'Invalid queue transition';end if;
 update public.clinic_queue_entries set status=p_next_status,status_version=status_version+1,
 updated_at=now(),called_at=case when p_next_status='called' then now() else called_at end,
 completed_at=case when p_next_status='completed' then now() else completed_at end
 where id=q.id;
 insert into public.clinic_queue_audit(queue_id,actor_id,action,previous_status,next_status)
 values(q.id,auth.uid(),'transitioned',q.status,p_next_status);
 return q.status_version+1;
end $$;
create function public.set_clinic_queue_priority(p_queue_id uuid,p_emergency boolean,p_version integer)
returns integer language plpgsql security definer set search_path='' as $$
declare q public.clinic_queue_entries%rowtype;
begin
 if auth.uid() is null or p_emergency is null then raise exception 'Authenticated staff action required';end if;
 select * into q from public.clinic_queue_entries where id=p_queue_id for update;
 if not found or not health_private.can_operate(q.clinic_id,'appointment') then
 raise exception 'Clinic staff required';end if;
 if p_version is distinct from q.status_version then raise exception 'Stale queue version';end if;
 if q.status not in ('waiting','called') then raise exception 'Only a waiting patient may be reprioritized';end if;
 if q.emergency_priority is distinct from p_emergency then
 update public.clinic_queue_entries set emergency_priority=p_emergency,status_version=status_version+1,
 updated_at=now() where id=q.id;
 insert into public.clinic_queue_audit(queue_id,actor_id,action,previous_status,next_status)
 values(q.id,auth.uid(),'priority_changed',q.status,q.status);
 return q.status_version+1;
 end if;
 return q.status_version;
end $$;
-- A walk-in visitor can receive a random bearer receipt, but cannot access any private source info.
-- Require login to respect the application's login-required non-emergency policy.
create function public.lookup_clinic_queue_receipt(p_receipt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.clinic_queue_entries%rowtype; token text;
begin
 if auth.uid() is null then raise exception 'Sign in to view clinic queue status';end if;
 if p_receipt is null or p_receipt !~ '^vfh-queue:v1:[0-9a-f]{48}$' then
 raise exception 'Invalid receipt';end if;
 token=substring(p_receipt from 14);
 select * into q from public.clinic_queue_entries
 where receipt_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8'))
 and created_at>now()-interval '2 days';
 if not found then raise exception 'Queue receipt expired or invalid';end if;
 return jsonb_build_object('token_number',q.token_number,'status',q.status,
 'emergency_priority',q.emergency_priority,'queue_day',q.queue_date);
end $$;
revoke all on function public.register_clinic_queue(uuid,uuid,uuid) from public,anon;
revoke all on function public.transition_clinic_queue(uuid,text,integer) from public,anon;
revoke all on function public.set_clinic_queue_priority(uuid,boolean,integer) from public,anon;
revoke all on function public.lookup_clinic_queue_receipt(text) from public,anon;
grant execute on function public.register_clinic_queue(uuid,uuid,uuid) to authenticated;
grant execute on function public.transition_clinic_queue(uuid,text,integer) to authenticated;
grant execute on function public.set_clinic_queue_priority(uuid,boolean,integer) to authenticated;
grant execute on function public.lookup_clinic_queue_receipt(text) to authenticated;
