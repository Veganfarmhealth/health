-- Phase 13: server-enforced provider re-verification and private review evidence.
-- Never deploy on production as part of isolated QA. Earlier migrations are preserved.
-- Column grants protect review evidence even when the RLS row is publicly readable.
revoke all on public.healthcare_network_providers from public, anon, authenticated;
grant select (
  id, category, name, description, address, city, state, pin_code,
  phone, website, species, capabilities, approved, published, active,
  verified_at, created_at, updated_at
) on public.healthcare_network_providers to anon, authenticated;
-- Internal verification columns are never readable through direct client table queries.
revoke all on public.healthcare_network_clinic_links from public, anon, authenticated;
grant select (provider_id, clinic_id, verified_at, revoked_at)
  on public.healthcare_network_clinic_links to authenticated;

-- The audit lives outside the exposed public schema, with no end-user table grants.
create table health_private.network_provider_audit (
 id uuid primary key default extensions.gen_random_uuid(),
 provider_id uuid not null references public.healthcare_network_providers(id),
 actor_id uuid not null references auth.users(id),
 action text not null check(action in ('profile_updated','review_approved','review_revoked','visibility_changed')),
 changed_at timestamptz not null default now(),
 previous_snapshot jsonb,
 detail text
);
create index network_provider_audit_provider_idx
 on health_private.network_provider_audit(provider_id, changed_at desc);
alter table health_private.network_provider_audit enable row level security;
revoke all on health_private.network_provider_audit from public, anon, authenticated;

-- Restricted administrative read replaces direct SELECT of private columns.
create function public.network_admin_provider_reviews()
returns table(
 id uuid, category text, name text, address text, city text, state text,
 pin_code text, phone text, website text, description text,
 species text[], capabilities text[], approved boolean, published boolean,
 active boolean, verified_at timestamptz, verification_note text,
 reviewed_by uuid, created_at timestamptz
) language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator required';
 end if;
 return query select p.id,p.category,p.name,p.address,p.city,p.state,p.pin_code,
 p.phone,p.website,p.description,p.species,p.capabilities,p.approved,p.published,
 p.active,p.verified_at,p.verification_note,p.reviewed_by,p.created_at
 from public.healthcare_network_providers p order by p.created_at desc limit 200;
end $$;
revoke all on function public.network_admin_provider_reviews() from public, anon;
grant execute on function public.network_admin_provider_reviews() to authenticated;

create function public.network_admin_clinic_links()
returns table(provider_id uuid,clinic_id uuid,verified_by uuid,evidence_note text,
 verified_at timestamptz,revoked_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator required';
 end if;
 return query select l.provider_id,l.clinic_id,l.verified_by,l.evidence_note,
 l.verified_at,l.revoked_at
 from public.healthcare_network_clinic_links l
 order by l.verified_at desc limit 200;
end $$;
revoke all on function public.network_admin_clinic_links() from public, anon;
grant execute on function public.network_admin_clinic_links() to authenticated;

create function public.network_admin_provider_audit(p_provider uuid)
returns table(action text, changed_at timestamptz, actor_id uuid, detail text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator required';
 end if;
 return query select a.action,a.changed_at,a.actor_id,a.detail
 from health_private.network_provider_audit a where a.provider_id=p_provider
 order by a.changed_at desc limit 100;
end $$;
revoke all on function public.network_admin_provider_audit(uuid) from public, anon;
grant execute on function public.network_admin_provider_audit(uuid) to authenticated;

-- All provider profile fields are server validated by the existing table constraints.
-- Every changed field is treated as material: no unreviewed public claims survive.
create function public.network_edit_provider(
 p_id uuid, p_category text, p_name text, p_address text, p_city text,
 p_state text, p_pin text, p_phone text, p_website text,
 p_description text, p_species text[], p_capabilities text[]
) returns boolean language plpgsql security definer set search_path='' as $$
declare old_row public.healthcare_network_providers%rowtype;
 new_category text:=btrim(coalesce(p_category,''));
 new_name text:=btrim(coalesce(p_name,''));
 new_address text:=btrim(coalesce(p_address,''));
 new_city text:=btrim(coalesce(p_city,''));
 new_state text:=btrim(coalesce(p_state,''));
 new_pin text:=btrim(coalesce(p_pin,''));
 new_phone text:=nullif(btrim(coalesce(p_phone,'')),'');
 new_website text:=nullif(btrim(coalesce(p_website,'')),'');
 new_description text:=btrim(coalesce(p_description,''));
 new_species text[]:=coalesce(p_species,'{}'::text[]);
 new_capabilities text[]:=coalesce(p_capabilities,'{}'::text[]);
 changed boolean;
begin
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator required';
 end if;
 select p.* into old_row from public.healthcare_network_providers p where p.id=p_id for update;
 if not found then raise exception 'Provider not found'; end if;
 changed := row(old_row.category,old_row.name,old_row.address,old_row.city,
 old_row.state,old_row.pin_code,old_row.phone,old_row.website,
 old_row.description,old_row.species,old_row.capabilities)
 is distinct from row(new_category,new_name,new_address,new_city,new_state,
 new_pin,new_phone,new_website,new_description,new_species,new_capabilities);
 if not changed then return true; end if;
 -- Keep the previous evidence only in the internal administrator audit table.
 insert into health_private.network_provider_audit
 (provider_id,actor_id,action,previous_snapshot,detail)
 values(p_id,auth.uid(),'profile_updated',to_jsonb(old_row),
 'All changed directory fields require independent re-verification');
 update public.healthcare_network_providers
 set category=new_category,name=new_name,address=new_address,city=new_city,
 state=new_state,pin_code=new_pin,phone=new_phone,website=new_website,
 description=new_description,species=new_species,capabilities=new_capabilities,
 approved=false,published=false,active=false,reviewed_by=null,verified_at=null,
 verification_note=null,updated_at=now()
 where id=p_id;
 -- Old clinic affiliation evidence may refer to the previous identity/capabilities.
 update public.healthcare_network_clinic_links set revoked_at=now()
 where provider_id=p_id and revoked_at is null;
 -- Previously authorized clinical referrals must never reappear on reapproval.
 update public.healthcare_network_referrals
 set status='cancelled',revoked_at=now()
 where provider_id=p_id and revoked_at is null
 and status in ('requested','accepted');
 return true;
end $$;
revoke all on function public.network_edit_provider(uuid,text,text,text,text,text,text,text,text,text,text[],text[]) from public, anon;
grant execute on function public.network_edit_provider(uuid,text,text,text,text,text,text,text,text,text,text[],text[]) to authenticated;

-- Preserve existing approval semantics while auditing every administrator decision.
create or replace function public.network_review_provider(
 p_id uuid,p_approve boolean,p_note text
) returns boolean language plpgsql security definer set search_path='' as $$
declare previous_row public.healthcare_network_providers%rowtype;
begin
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator required';
 end if;
 if p_approve is null or (p_approve and length(btrim(coalesce(p_note,'')))<8) then
  raise exception 'Explicit decision and documented verification evidence required';
 end if;
 select p.* into previous_row from public.healthcare_network_providers p
 where p.id=p_id for update;
 if not found then raise exception 'Provider not found'; end if;
 update public.healthcare_network_providers
 set approved=p_approve,published=p_approve,active=p_approve,
 reviewed_by=auth.uid(),verified_at=case when p_approve then now() else null end,
 verification_note=nullif(btrim(p_note),''),updated_at=now()
 where id=p_id;
 insert into health_private.network_provider_audit
 (provider_id,actor_id,action,previous_snapshot,detail)
 values(p_id,auth.uid(),case when p_approve then 'review_approved' else 'review_revoked' end,
 to_jsonb(previous_row),'Administrator recorded an independent verification decision');
 return true;
end $$;

create or replace function public.network_set_provider_active(p_id uuid,p_active boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare previous_row public.healthcare_network_providers%rowtype;
begin
 if auth.uid() is null or not health_private.is_health_admin() or p_active is null then
  raise exception 'Administrator and explicit visibility decision required';
 end if;
 select p.* into previous_row from public.healthcare_network_providers p
 where p.id=p_id and p.approved and p.published and p.verified_at is not null for update;
 if not found then raise exception 'Provider not approved and verified'; end if;
 update public.healthcare_network_providers set active=p_active,updated_at=now() where id=p_id;
 insert into health_private.network_provider_audit
 (provider_id,actor_id,action,previous_snapshot,detail)
 values(p_id,auth.uid(),'visibility_changed',to_jsonb(previous_row),
 case when p_active then 'Provider reactivated' else 'Provider suspended' end);
 return true;
end $$;

-- PostgreSQL POSIX regular expressions reject counted repetitions above 255.
-- The initial directory schema used {4,500} for the website field, which
-- raised SQLSTATE 2201B on provider INSERT even for valid HTTPS addresses.
-- Preserve the original 500-character limit using length() instead.
alter table public.healthcare_network_providers
 drop constraint if exists healthcare_network_providers_website_check;
alter table public.healthcare_network_providers
 add constraint healthcare_network_providers_website_check
 check (website is null or (
   length(website) <= 508 and website ~ '^https://[^[:space:]]{4,}$'
 ));
