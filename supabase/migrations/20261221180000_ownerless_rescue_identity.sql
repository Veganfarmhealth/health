-- Feature 12 Stage 1B: rescued-animal custody is NOT an ownership claim.
-- Every mutation is a narrowly authorized RPC; no medical records are exposed.
create table public.rescue_animal_registry(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 rescue_health_id text not null unique check(rescue_health_id ~ '^VFH-R-[0-9A-F]{32}$'),
 registered_by uuid references auth.users(id) on delete set null,
 owner_user_id uuid references auth.users(id) on delete set null,
 species text not null check(species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other')),
 animal_label text not null check(length(btrim(animal_label)) between 2 and 80),
 registration_nonce uuid not null,
 registered_at timestamptz not null default now(),
 ownership_verified_at timestamptz,
 unique(registered_by,registration_nonce)
);
alter table public.rescue_animal_registry enable row level security;
revoke all on public.rescue_animal_registry from public,anon,authenticated;
grant select on public.rescue_animal_registry to authenticated;
create policy rescue_registry_private_read on public.rescue_animal_registry for select to authenticated
 using(registered_by=(select auth.uid()) or owner_user_id=(select auth.uid()) or health_private.is_health_admin());

create table public.rescue_animal_claims(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 animal_id uuid not null references public.rescue_animal_registry(id),
 claimant_id uuid not null references auth.users(id),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 requested_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 check ((status='pending' and reviewed_at is null and reviewed_by is null) or (status<>'pending' and reviewed_at is not null and reviewed_by is not null))
);
create unique index rescue_animal_only_one_pending_claim on public.rescue_animal_claims(animal_id) where status='pending';
alter table public.rescue_animal_claims enable row level security;
revoke all on public.rescue_animal_claims from public,anon,authenticated;
grant select on public.rescue_animal_claims to authenticated;
create policy rescue_claim_private_read on public.rescue_animal_claims for select to authenticated
 using(claimant_id=(select auth.uid()) or health_private.is_health_admin()
   or exists(select 1 from public.rescue_animal_registry a where a.id=animal_id and a.registered_by=(select auth.uid())));

create table public.rescue_animal_audit(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 animal_id uuid not null references public.rescue_animal_registry(id),
 actor_id uuid references auth.users(id) on delete set null,
 event_kind text not null check(event_kind in ('registered','claim_requested','claim_approved','claim_rejected','transfer_initiated','transferred')),
 occurred_at timestamptz not null default now()
);
alter table public.rescue_animal_audit enable row level security;
revoke all on public.rescue_animal_audit from public,anon,authenticated;
grant select on public.rescue_animal_audit to authenticated;
create policy rescue_audit_private_read on public.rescue_animal_audit for select to authenticated
 using(health_private.is_health_admin() or exists(select 1 from public.rescue_animal_registry a
  where a.id=animal_id and (a.registered_by=(select auth.uid()) or a.owner_user_id=(select auth.uid()))));

create table public.rescue_animal_transfer_tokens(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 animal_id uuid not null references public.rescue_animal_registry(id),
 from_owner uuid not null references auth.users(id),
 token_hash bytea not null unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 consumed_at timestamptz,
 accepted_by uuid references auth.users(id)
);
alter table public.rescue_animal_transfer_tokens enable row level security;
revoke all on public.rescue_animal_transfer_tokens from public,anon,authenticated;
-- No direct SELECT; owner-only issuance and recipient-only acceptance are RPC-mediated.

create function public.register_ownerless_rescue_animal(p_species text,p_label text,p_nonce uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare animal_id uuid;
begin
 if auth.uid() is null or p_nonce is null then raise exception 'Authenticated rescuer and unique intake key required';end if;
 if p_species is null or p_species not in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other')
 or p_label is null or length(btrim(p_label)) not between 2 and 80 then raise exception 'Invalid rescue intake'; end if;
 insert into public.rescue_animal_registry(rescue_health_id,registered_by,species,animal_label,registration_nonce)
 values('VFH-R-'||upper(pg_catalog.encode(extensions.gen_random_bytes(16),'hex')),auth.uid(),p_species,btrim(p_label),p_nonce)
 on conflict(registered_by,registration_nonce) do nothing returning id into animal_id;
 if animal_id is null then
  select id into animal_id from public.rescue_animal_registry where registered_by=auth.uid()
  and registration_nonce=p_nonce and species=p_species and animal_label=btrim(p_label);
  if animal_id is null then raise exception 'Intake key already used with different details';end if;
 else
  insert into public.rescue_animal_audit(animal_id,actor_id,event_kind)values(animal_id,auth.uid(),'registered');
 end if;
 return animal_id;
end $$;
revoke all on function public.register_ownerless_rescue_animal(text,text,uuid) from public,anon;
grant execute on function public.register_ownerless_rescue_animal(text,text,uuid) to authenticated;

create function public.request_rescue_ownership_claim(p_rescue_health_id text,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare animal public.rescue_animal_registry%rowtype; claim_id uuid;
begin
 if auth.uid() is null or p_confirm is distinct from true then raise exception 'Explicit claimant consent and authentication required';end if;
 select * into animal from public.rescue_animal_registry where rescue_health_id=p_rescue_health_id for update;
 if not found then raise exception 'Rescue identity not found';end if;
 if animal.owner_user_id is not null then raise exception 'Rescue identity already has verified owner';end if;
 select id into claim_id from public.rescue_animal_claims where animal_id=animal.id and status='pending';
 if claim_id is not null then
  if not exists(select 1 from public.rescue_animal_claims where id=claim_id and claimant_id=auth.uid()) then
    raise exception 'A claim is already under independent review';
  end if;
  return claim_id;
 end if;
 insert into public.rescue_animal_claims(animal_id,claimant_id)values(animal.id,auth.uid()) returning id into claim_id;
 insert into public.rescue_animal_audit(animal_id,actor_id,event_kind) values(animal.id,auth.uid(),'claim_requested');
 return claim_id;
end $$;
revoke all on function public.request_rescue_ownership_claim(text,boolean) from public,anon;
grant execute on function public.request_rescue_ownership_claim(text,boolean) to authenticated;

create function public.review_rescue_ownership_claim(p_claim_id uuid,p_approve boolean,p_evidence_verified boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare c public.rescue_animal_claims%rowtype; a public.rescue_animal_registry%rowtype;
begin
 if auth.uid() is null or not health_private.is_health_admin() then raise exception 'Independent administrator required';end if;
 if p_approve is null or (p_approve and p_evidence_verified is distinct from true) then raise exception 'External evidence review required';end if;
 select * into c from public.rescue_animal_claims where id=p_claim_id for update;
 if not found or c.status<>'pending' then raise exception 'Pending claim required';end if;
 select * into a from public.rescue_animal_registry where id=c.animal_id for update;
 if a.owner_user_id is not null or auth.uid()=c.claimant_id or auth.uid()=a.registered_by then raise exception 'Independent review or unowned identity required';end if;
 update public.rescue_animal_claims set status=case when p_approve then 'approved' else 'rejected' end,
  reviewed_by=auth.uid(),reviewed_at=now() where id=c.id;
 if p_approve then update public.rescue_animal_registry set owner_user_id=c.claimant_id,ownership_verified_at=now() where id=a.id;end if;
 insert into public.rescue_animal_audit(animal_id,actor_id,event_kind)
 values(a.id,auth.uid(),case when p_approve then 'claim_approved' else 'claim_rejected' end);
 return true;
end $$;
revoke all on function public.review_rescue_ownership_claim(uuid,boolean,boolean) from public,anon;
grant execute on function public.review_rescue_ownership_claim(uuid,boolean,boolean) to authenticated;

-- A current verified owner explicitly initiates an expiring, opaque transfer invitation.
-- Acceptance is a second authenticated, independent consent action.
create function public.initiate_rescue_ownership_transfer(p_rescue_health_id text,p_confirm boolean)
returns text language plpgsql security definer set search_path='' as $$
declare a public.rescue_animal_registry%rowtype; secret text;
begin
 if auth.uid() is null or p_confirm is distinct from true then raise exception 'Explicit owner consent required';end if;
 select * into a from public.rescue_animal_registry where rescue_health_id=p_rescue_health_id for update;
 if not found or a.owner_user_id is distinct from auth.uid() then raise exception 'Current verified owner required';end if;
 update public.rescue_animal_transfer_tokens set revoked_at=now() where animal_id=a.id and revoked_at is null and consumed_at is null;
 secret=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.rescue_animal_transfer_tokens(animal_id,from_owner,token_hash,expires_at)
 values(a.id,auth.uid(),pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')),now()+interval '48 hours');
 insert into public.rescue_animal_audit(animal_id,actor_id,event_kind)values(a.id,auth.uid(),'transfer_initiated');
 return 'vfh-rescue-transfer:v1:'||secret;
end $$;
revoke all on function public.initiate_rescue_ownership_transfer(text,boolean) from public,anon;
grant execute on function public.initiate_rescue_ownership_transfer(text,boolean) to authenticated;

create function public.accept_rescue_ownership_transfer(p_token text,p_confirm boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare t public.rescue_animal_transfer_tokens%rowtype; a public.rescue_animal_registry%rowtype;
secret text;
begin
 if auth.uid() is null or p_confirm is distinct from true then raise exception 'Recipient must consent while signed in';end if;
 if p_token is null or length(p_token)<>71 or left(p_token,23)<>'vfh-rescue-transfer:v1:'
  or substring(p_token from 24) !~ '^[0-9a-f]{48}$' then raise exception 'Invalid transfer token';end if;
 secret=substring(p_token from 24);
 select * into t from public.rescue_animal_transfer_tokens
  where token_hash=pg_catalog.sha256(pg_catalog.convert_to(secret,'UTF8')) for update;
 if not found or t.expires_at<=now() or t.consumed_at is not null or t.revoked_at is not null then
  raise exception 'Transfer expired, revoked or already used';end if;
 select * into a from public.rescue_animal_registry where id=t.animal_id for update;
 if a.owner_user_id is distinct from t.from_owner or auth.uid()=t.from_owner then raise exception 'Recipient is not eligible';end if;
 update public.rescue_animal_registry set owner_user_id=auth.uid(),ownership_verified_at=now() where id=a.id;
 update public.rescue_animal_transfer_tokens set consumed_at=now(),accepted_by=auth.uid() where id=t.id;
 insert into public.rescue_animal_audit(animal_id,actor_id,event_kind) values(a.id,auth.uid(),'transferred');
 return true;
end $$;
revoke all on function public.accept_rescue_ownership_transfer(text,boolean) from public,anon;
grant execute on function public.accept_rescue_ownership_transfer(text,boolean) to authenticated;
