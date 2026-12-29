-- Clinical A Feature 12/13: owner-consented animal-wide caregiver grants.
-- This is not ownership, clinic consent, a medical-file share, or diagnostic authority.
create table public.animal_caregiver_grants (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 caregiver_id uuid references auth.users(id) on delete cascade,
 invitation_hash bytea not null unique,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 revoked_at timestamptz,
 check(expires_at>created_at and expires_at<=created_at+interval '168 hours'),
 check((caregiver_id is null and accepted_at is null) or
       (caregiver_id is not null and accepted_at is not null)),
 check(caregiver_id is distinct from owner_id)
);
create index animal_caregiver_owner_history
 on public.animal_caregiver_grants(owner_id,animal_id,created_at desc);
create index animal_caregiver_active_inbox
 on public.animal_caregiver_grants(caregiver_id,expires_at)
 where revoked_at is null and accepted_at is not null;
alter table public.animal_caregiver_grants enable row level security;
revoke all on public.animal_caregiver_grants from public,anon,authenticated;
-- Never expose invitation hash, including to owners. A token is returned once.
grant select(id,animal_id,owner_id,caregiver_id,created_at,expires_at,accepted_at,revoked_at)
 on public.animal_caregiver_grants to authenticated;
create policy current_animal_owner_caregiver_grants on public.animal_caregiver_grants
 for select to authenticated using(
 health_private.health_account_usable() and owner_id=(select auth.uid())
 and exists(select 1 from public.customer_animals a
  where a.id=animal_id and a.user_id=owner_id));

create table public.animal_caregiver_audit(
 id bigint generated always as identity primary key,
 grant_id uuid not null references public.animal_caregiver_grants(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 event_kind text not null check(event_kind in ('invited','accepted','revoked','recovery_reported')),
 occurred_at timestamptz not null default now()
);
alter table public.animal_caregiver_audit enable row level security;
revoke all on public.animal_caregiver_audit from public,anon,authenticated;
grant select on public.animal_caregiver_audit to authenticated;
create policy animal_caregiver_owner_audit on public.animal_caregiver_audit
 for select to authenticated using(
 health_private.health_account_usable() and exists(
 select 1 from public.animal_caregiver_grants g
 join public.customer_animals a on a.id=g.animal_id
 where g.id=grant_id and g.owner_id=(select auth.uid())
 and a.user_id=g.owner_id));

create function public.invite_animal_caregiver(
 p_animal uuid,p_hours integer,p_confirm boolean)
returns text language plpgsql security definer set search_path='' as $body$
declare secret text; record_id uuid; actor uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable()
  or p_confirm is distinct from true or p_hours is null
  or p_hours not between 1 and 168 then
   raise exception 'Explicit active owner consent for 1-168 hours required';
 end if;
 perform 1 from public.customer_animals
  where id=p_animal and user_id=actor for update;
 if not found then raise exception 'Current animal owner required'; end if;
 secret=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.animal_caregiver_grants(animal_id,owner_id,invitation_hash,expires_at)
 values(p_animal,actor,pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')),
        now()+make_interval(hours=>p_hours))
 returning id into record_id;
 insert into public.animal_caregiver_audit(grant_id,actor_id,event_kind)
 values(record_id,actor,'invited');
 return 'vfh-caregiver:v1:'||secret;
end $body$;
revoke all on function public.invite_animal_caregiver(uuid,integer,boolean)
 from public,anon;
grant execute on function public.invite_animal_caregiver(uuid,integer,boolean)
 to authenticated;

create function public.accept_animal_caregiver_invitation(
 p_token text,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $body$
declare g public.animal_caregiver_grants%rowtype;
 actor uuid:=(select auth.uid()); secret text;
begin
 if not health_private.health_account_usable()
   or p_confirm is distinct from true
   or p_token is null or p_token !~ '^vfh-caregiver:v1:[0-9a-f]{48}$' then
  raise exception 'Current signed-in recipient and valid invitation required';
 end if;
 secret=substring(p_token from 18);
 select * into g from public.animal_caregiver_grants
 where invitation_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8'))
 for update;
 if not found or g.revoked_at is not null or g.expires_at<=now()
  or g.accepted_at is not null or g.caregiver_id is not null
  or g.owner_id=actor or not exists(
    select 1 from public.customer_animals a
    where a.id=g.animal_id and a.user_id=g.owner_id)
 then raise exception 'Caregiver invitation unavailable';end if;
 update public.animal_caregiver_grants
 set caregiver_id=actor,accepted_at=now(),
  invitation_hash=pg_catalog.sha256(extensions.gen_random_bytes(32))
 where id=g.id;
 insert into public.animal_caregiver_audit(grant_id,actor_id,event_kind)
 values(g.id,actor,'accepted');
 return g.id;
end $body$;
revoke all on function public.accept_animal_caregiver_invitation(text,boolean)
 from public,anon;
grant execute on function public.accept_animal_caregiver_invitation(text,boolean)
 to authenticated;

create function public.revoke_animal_caregiver(p_grant uuid)
returns boolean language plpgsql security definer set search_path='' as $body$
declare g public.animal_caregiver_grants%rowtype; actor uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable() or p_grant is null
 then raise exception 'Active account required';end if;
 select * into g from public.animal_caregiver_grants where id=p_grant for update;
 if not found or g.revoked_at is not null or
   ((actor is distinct from g.caregiver_id) and
    (actor is distinct from g.owner_id or not exists(
     select 1 from public.customer_animals a
     where a.id=g.animal_id and a.user_id=actor))) then
  raise exception 'Current owner or assigned caregiver required';
 end if;
 update public.animal_caregiver_grants
  set revoked_at=now(),invitation_hash=pg_catalog.sha256(extensions.gen_random_bytes(32))
 where id=g.id;
 insert into public.animal_caregiver_audit(grant_id,actor_id,event_kind)
 values(g.id,actor,'revoked');
 return true;
end $body$;
revoke all on function public.revoke_animal_caregiver(uuid) from public,anon;
grant execute on function public.revoke_animal_caregiver(uuid) to authenticated;

create function public.animal_caregiver_inbox()
returns table(grant_id uuid,animal_id uuid,animal_label text,
 expires_at timestamptz)
language sql stable security definer set search_path='' as $body$
 select g.id,a.id,a.name,g.expires_at
 from public.animal_caregiver_grants g
 join public.customer_animals a on a.id=g.animal_id and a.user_id=g.owner_id
 where health_private.health_account_usable()
  and g.caregiver_id=(select auth.uid()) and g.accepted_at is not null
  and g.revoked_at is null and g.expires_at>now()
 order by g.accepted_at desc limit 100;
$body$;
revoke all on function public.animal_caregiver_inbox() from public,anon;
grant execute on function public.animal_caregiver_inbox() to authenticated;

-- Authorized caregivers can submit *observations* without seeing historical
-- medical notes, prescriptions, images, or any owner's identity/contact details.
-- Lock the grant to serialize revocation with in-flight recovery submissions.
create function public.record_caregiver_recovery(
 p_animal uuid,p_appetite text,p_activity text,p_symptoms text,p_note text)
returns uuid language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid()); grant_id uuid; result uuid;
begin
 if not health_private.health_account_usable()
   or (p_appetite is null and p_activity is null
       and nullif(btrim(coalesce(p_symptoms,'')),'') is null)
   or (p_appetite is not null and p_appetite not in ('normal','reduced','none','unknown'))
   or (p_activity is not null and p_activity not in ('normal','reduced','immobile','unknown'))
   or length(coalesce(p_symptoms,''))>600
   or length(coalesce(p_note,''))>600 then
  raise exception 'Signed-in caregiver and a valid non-diagnostic observation required';
 end if;
 perform 1 from public.customer_animals where id=p_animal for share;
 if not found then raise exception 'Animal identity unavailable';end if;
 select g.id into grant_id from public.animal_caregiver_grants g
 join public.customer_animals a on a.id=g.animal_id and a.user_id=g.owner_id
 where g.animal_id=p_animal and g.caregiver_id=actor
  and g.accepted_at is not null and g.revoked_at is null and g.expires_at>now()
 order by g.accepted_at desc limit 1 for share of g;
 if grant_id is null then
  raise exception 'Current explicit animal caregiver permission required';
 end if;
 insert into public.animal_recovery_updates
  (animal_id,author_id,appetite,activity,symptoms,note)
 values (p_animal,actor,p_appetite,p_activity,
   nullif(btrim(p_symptoms),''),nullif(btrim(p_note),''))
 returning id into result;
 insert into public.animal_caregiver_audit(grant_id,actor_id,event_kind)
 values(grant_id,actor,'recovery_reported');
 return result;
end $body$;
revoke all on function public.record_caregiver_recovery(uuid,text,text,text,text)
 from public,anon;
grant execute on function public.record_caregiver_recovery(uuid,text,text,text,text)
 to authenticated;

comment on table public.animal_caregiver_grants is
 'Explicit per-animal 1-168-hour caregiver invitation. Grants observation-only authorship, never owner, clinical, clinic, QR, photograph or medical document access.';
