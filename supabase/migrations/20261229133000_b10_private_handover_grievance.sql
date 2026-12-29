-- B-10 Stage 3: private rescue evidence register, verified clinic handover,
-- and independently adjudicated rescue grievances. No dispatch or medical diagnosis.
-- This migration creates a private Storage bucket but deliberately does not grant
-- upload permissions until an authorized upload/inspection service is certified.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vfh-rescue-evidence-private','vfh-rescue-evidence-private',false,5242880,
 array['application/pdf','image/jpeg','image/png']::text[])
on conflict(id) do nothing;

create table public.vfh_rescue_evidence(
 id uuid primary key default extensions.gen_random_uuid(),
 emergency_id uuid not null references public.vfh_rescue_emergency_requests(id) on delete restrict,
 uploaded_by uuid not null references auth.users(id) on delete restrict,
 storage_path text not null unique,
 content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png')),
 size_bytes integer not null check(size_bytes between 1 and 5242880),
 description text not null check(length(btrim(description)) between 8 and 250),
 recorded_at timestamptz not null default now(),
 check(storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$')
);
alter table public.vfh_rescue_evidence enable row level security;
revoke all on public.vfh_rescue_evidence from public,anon,authenticated;
-- No storage.objects INSERT / SELECT / signing policies added here.
-- Evidence activation requires a separate authenticated file service and
-- exact object-integrity verification, not trusting client-submitted metadata.

create table public.vfh_rescue_clinic_handovers(
 emergency_id uuid primary key references public.vfh_rescue_emergency_requests(id) on delete restrict,
 clinic_id uuid not null references public.clinics(id) on delete restrict,
 recorded_by uuid not null references auth.users(id) on delete restrict,
 receiving_staff_id uuid references auth.users(id) on delete restrict,
 status text not null default 'proposed' check(status in ('proposed','received','declined')),
 reason text not null check(length(btrim(reason)) between 15 and 500),
 created_at timestamptz not null default now(),
 responded_at timestamptz,
 check((status='proposed' and receiving_staff_id is null and responded_at is null)
 or (status<>'proposed' and receiving_staff_id is not null and responded_at is not null))
);
alter table public.vfh_rescue_clinic_handovers enable row level security;
revoke all on public.vfh_rescue_clinic_handovers from public,anon,authenticated;

create table public.vfh_rescue_grievances(
 id uuid primary key default extensions.gen_random_uuid(),
 emergency_id uuid not null references public.vfh_rescue_emergency_requests(id) on delete restrict,
 reporter_id uuid not null references auth.users(id) on delete restrict,
 reason text not null check(length(btrim(reason)) between 20 and 2000),
 status text not null default 'pending' check(status in ('pending','reviewing','resolved','rejected')),
 submitted_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 decision_note text,
 unique(emergency_id,reporter_id),
 check((status='pending' and reviewed_by is null and reviewed_at is null and decision_note is null)
 or (status<>'pending' and reviewed_by is not null and reviewed_at is not null
 and length(btrim(decision_note)) between 20 and 1000))
);
alter table public.vfh_rescue_grievances enable row level security;
revoke all on public.vfh_rescue_grievances from public,anon,authenticated;

create function public.vfh_my_rescue_case_history(p_emergency uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;
begin
 if not health_private.health_account_usable() then raise exception 'Active account required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency;
 if not found or (not health_private.is_health_admin() and
 (e.coordinator_id is distinct from (select auth.uid()) or not exists(
  select 1 from public.rescue_animal_registry r where r.id=e.rescue_id
  and coalesce(r.owner_user_id,r.registered_by)=(select auth.uid()))))
 then raise exception 'Case unavailable';end if;
 return pg_catalog.jsonb_build_object(
  'emergency_id',e.id,'rescue_id',e.rescue_id,'state',e.state,
  'events',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'kind',v.event_kind,'at',v.occurred_at,'actor_id',v.actor_id)
   order by v.occurred_at,v.id)
    from public.vfh_rescue_emergency_events v where v.emergency_id=e.id),'[]'::jsonb),
  'handover', (select pg_catalog.jsonb_build_object('clinic_id',h.clinic_id,'status',h.status,
   'created_at',h.created_at,'responded_at',h.responded_at)
   from public.vfh_rescue_clinic_handovers h where h.emergency_id=e.id),
  'grievances',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'id',g.id,'status',g.status,'submitted_at',g.submitted_at,'reviewed_at',g.reviewed_at))
   from public.vfh_rescue_grievances g where g.emergency_id=e.id
   and (health_private.is_health_admin() or g.reporter_id=(select auth.uid()))),'[]'::jsonb)
 );
end $body$;
revoke all on function public.vfh_my_rescue_case_history(uuid) from public,anon;
grant execute on function public.vfh_my_rescue_case_history(uuid) to authenticated;

create function public.vfh_submit_rescue_grievance(p_emergency uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype; outcome uuid;
begin
 if not health_private.health_account_usable()
 or length(btrim(coalesce(p_reason,''))) not between 20 and 2000
 then raise exception 'Authenticated grievance description required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency;
 if not found or e.coordinator_id is distinct from (select auth.uid()) or not exists(
  select 1 from public.rescue_animal_registry r where r.id=e.rescue_id
   and coalesce(r.owner_user_id,r.registered_by)=(select auth.uid()))
 then raise exception 'Current rescue coordinator required';end if;
 insert into public.vfh_rescue_grievances(emergency_id,reporter_id,reason)
 values(e.id,(select auth.uid()),btrim(p_reason)) returning id into outcome;
 return outcome;
end $body$;
revoke all on function public.vfh_submit_rescue_grievance(uuid,text) from public,anon;
grant execute on function public.vfh_submit_rescue_grievance(uuid,text) to authenticated;

create function public.vfh_admin_review_rescue_grievance(p_grievance uuid,p_decision text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare g public.vfh_rescue_grievances%rowtype;
begin
 if not health_private.health_account_usable() or not health_private.is_health_admin()
 or p_decision not in ('reviewing','resolved','rejected')
 or length(btrim(coalesce(p_note,''))) not between 20 and 1000
 then raise exception 'Independent administrator and documented review required';end if;
 select * into g from public.vfh_rescue_grievances where id=p_grievance for update;
 if not found or g.status not in ('pending','reviewing') or g.reporter_id=(select auth.uid())
 then raise exception 'Pending independent grievance required';end if;
 update public.vfh_rescue_grievances set status=p_decision,reviewed_by=(select auth.uid()),
 reviewed_at=now(),decision_note=btrim(p_note) where id=g.id;
 return true;
end $body$;
revoke all on function public.vfh_admin_review_rescue_grievance(uuid,text,text) from public,anon;
grant execute on function public.vfh_admin_review_rescue_grievance(uuid,text,text) to authenticated;

create function public.vfh_admin_propose_rescue_handover(p_emergency uuid,p_clinic uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;
begin
 if not health_private.health_account_usable() or not health_private.is_health_admin()
 or length(btrim(coalesce(p_reason,''))) not between 15 and 500 then
  raise exception 'Verified administrator and handover purpose required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found or e.state not in ('assigned','accepted') then raise exception 'Active assigned case required';end if;
 if not exists(select 1 from public.clinics c where c.id=p_clinic
  and c.active and c.published and c.verification_status='approved'
  and c.identity_checked_at is not null and c.registration_checked_at is not null
  and c.qualifications_checked_at is not null and c.clinic_checked_at is not null)
 then raise exception 'Current verified clinic required';end if;
 insert into public.vfh_rescue_clinic_handovers(emergency_id,clinic_id,recorded_by,reason)
 values(e.id,p_clinic,(select auth.uid()),btrim(p_reason));
 return true;
end $body$;
revoke all on function public.vfh_admin_propose_rescue_handover(uuid,uuid,text) from public,anon;
grant execute on function public.vfh_admin_propose_rescue_handover(uuid,uuid,text) to authenticated;

create function public.vfh_clinic_respond_rescue_handover(p_emergency uuid,p_accept boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
declare h public.vfh_rescue_clinic_handovers%rowtype;
begin
 if not health_private.health_account_usable() or p_accept is null then raise exception 'Current authenticated clinic response required';end if;
 select * into h from public.vfh_rescue_clinic_handovers where emergency_id=p_emergency for update;
 if not found or h.status<>'proposed' or not health_private.can_operate(h.clinic_id,'appointment')
 or not exists(select 1 from public.clinics c where c.id=h.clinic_id
  and c.active and c.published and c.verification_status='approved')
 then raise exception 'Current receiving clinic authorization required';end if;
 update public.vfh_rescue_clinic_handovers set
 status=case when p_accept then 'received' else 'declined' end,
 receiving_staff_id=(select auth.uid()),responded_at=now() where emergency_id=h.emergency_id;
 return true;
end $body$;
revoke all on function public.vfh_clinic_respond_rescue_handover(uuid,boolean) from public,anon;
grant execute on function public.vfh_clinic_respond_rescue_handover(uuid,boolean) to authenticated;

comment on table public.vfh_rescue_evidence is
 'Private evidence metadata; no upload or retrieval access granted until private object validation and lifecycle are certified.';
comment on table public.vfh_rescue_clinic_handovers is
 'Handover proposals are not evidence of clinic acceptance, emergency dispatch or clinical recovery.';
