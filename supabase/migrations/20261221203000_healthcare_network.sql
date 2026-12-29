-- Phase 8 Feature 17: independent verified healthcare service providers.
-- No provider data is manufactured. Only administrators may add, verify, publish,
-- revoke or delete a provider. Public reads require all three safety gates.
create table public.healthcare_network_providers(
 id uuid primary key default extensions.gen_random_uuid(),
 category text not null check(category in
 ('veterinary_hospital','veterinary_doctor','diagnostic_laboratory',
 'animal_ambulance','animal_transport','rehabilitation_centre',
 'specialized_treatment','animal_shelter','rescue_organization')),
 name text not null check(length(btrim(name)) between 3 and 160),
 description text not null default '' check(length(description)<=1500),
 address text not null check(length(btrim(address)) between 5 and 300),
 city text not null check(length(btrim(city)) between 2 and 100),
 state text not null check(length(btrim(state)) between 2 and 100),
 pin_code text not null check(pin_code ~ '^[1-9][0-9]{5}$'),
 phone text check(phone is null or phone ~ '^[+0-9 ()-]{7,24}$'),
 website text check(website is null or website ~ '^https://[^[:space:]]{4,500}$'),
 species text[] not null default '{}',
 capabilities text[] not null default '{}',
 approved boolean not null default false,
 published boolean not null default false,
 active boolean not null default false,
 reviewed_by uuid references auth.users(id),
 verified_at timestamptz,
 verification_note text check(length(coalesce(verification_note,''))<=1200),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(cardinality(species)<=20 and cardinality(capabilities)<=30),
 check(not (approved or published or active) or (reviewed_by is not null and verified_at is not null)),
 check(not published or approved),
 check(not active or (approved and published))
);
create index healthcare_network_city_category_idx on public.healthcare_network_providers(lower(city),category)
 where approved and published and active;
create index healthcare_network_pin_idx on public.healthcare_network_providers(pin_code)
 where approved and published and active;
alter table public.healthcare_network_providers enable row level security;
revoke all on public.healthcare_network_providers from public,anon,authenticated;
grant select on public.healthcare_network_providers to anon,authenticated;
create policy network_public_verified_read on public.healthcare_network_providers
 for select to anon,authenticated
 using(approved and published and active and verified_at is not null and reviewed_by is not null);
create policy network_admin_read on public.healthcare_network_providers
 for select to authenticated using(health_private.is_health_admin());
-- No client DML grants. Approval and visibility require current real platform administrator.
create function public.network_create_provider(
 p_category text,p_name text,p_address text,p_city text,p_state text,p_pin text,
 p_phone text,p_website text,p_description text,p_species text[],p_capabilities text[]
) returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
 if auth.uid() is null or not health_private.is_health_admin() then raise exception 'Platform administrator required';end if;
 insert into public.healthcare_network_providers
 (category,name,address,city,state,pin_code,phone,website,description,species,capabilities)
 values(p_category,btrim(p_name),btrim(p_address),btrim(p_city),btrim(p_state),
 p_pin,nullif(btrim(p_phone),''),nullif(btrim(p_website),''),
 coalesce(p_description,''),coalesce(p_species,'{}'),coalesce(p_capabilities,'{}'))
 returning id into new_id;
 return new_id;
end $$;
create function public.network_review_provider(
 p_id uuid,p_approve boolean,p_note text
) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() then raise exception 'Platform administrator required';end if;
 if p_approve is null or (p_approve and length(btrim(coalesce(p_note,'')))<8) then
 raise exception 'Explicit decision and documented verification evidence required';end if;
 update public.healthcare_network_providers
 set approved=p_approve,published=p_approve,active=p_approve,reviewed_by=auth.uid(),
 verified_at=case when p_approve then now() else null end,
 verification_note=nullif(btrim(p_note),''),updated_at=now()
 where id=p_id;
 if not found then raise exception 'Provider not found';end if;
 return true;
end $$;
create function public.network_set_provider_active(p_id uuid,p_active boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() or p_active is null then
 raise exception 'Administrator and explicit visibility decision required';end if;
 update public.healthcare_network_providers set active=p_active,updated_at=now()
 where id=p_id and approved and published and verified_at is not null;
 if not found then raise exception 'Provider not approved and verified';end if;
 return true;
end $$;
revoke all on function public.network_create_provider(text,text,text,text,text,text,text,text,text,text[],text[]) from public,anon;
revoke all on function public.network_review_provider(uuid,boolean,text) from public,anon;
revoke all on function public.network_set_provider_active(uuid,boolean) from public,anon;
grant execute on function public.network_create_provider(text,text,text,text,text,text,text,text,text,text[],text[]) to authenticated;
grant execute on function public.network_review_provider(uuid,boolean,text) to authenticated;
grant execute on function public.network_set_provider_active(uuid,boolean) to authenticated;
comment on table public.healthcare_network_providers is 'Admin-reviewed provider directory. Verified profile/capabilities are historical claims, not live availability, emergency response or appointment capacity.';
