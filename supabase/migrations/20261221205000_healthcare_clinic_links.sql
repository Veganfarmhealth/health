-- Phase 10 Feature 17: independently reviewed provider to verified clinic linkage.
-- Directory verification is not proof that an entity operates a particular clinic.
create table public.healthcare_network_clinic_links (
 provider_id uuid not null references public.healthcare_network_providers(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 verified_by uuid not null references auth.users(id),
 evidence_note text not null check(length(btrim(evidence_note)) between 12 and 1000),
 verified_at timestamptz not null default now(),
 revoked_at timestamptz,
 primary key(provider_id,clinic_id)
);
create index healthcare_network_clinic_links_by_clinic on public.healthcare_network_clinic_links(clinic_id) where revoked_at is null;
alter table public.healthcare_network_clinic_links enable row level security;
revoke all on public.healthcare_network_clinic_links from public,anon,authenticated;
grant select on public.healthcare_network_clinic_links to authenticated;
create policy healthcare_clinic_link_verified_read on public.healthcare_network_clinic_links
 for select to authenticated using(revoked_at is null and exists(
 select 1 from public.healthcare_network_providers p
 join public.clinics c on c.id=healthcare_network_clinic_links.clinic_id
 where p.id=provider_id and p.approved and p.published and p.active and p.verified_at is not null
 and c.active and c.published and c.verification_status='approved'
 ));
create policy healthcare_clinic_link_admin_read on public.healthcare_network_clinic_links
 for select to authenticated using(health_private.is_health_admin());

create function public.network_review_clinic_link(p_provider uuid,p_clinic uuid,p_approve boolean,p_evidence text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.is_health_admin() then raise exception 'Administrator approval required';end if;
 if p_approve is null or length(btrim(coalesce(p_evidence,''))) not between 12 and 1000
 then raise exception 'Documented independent evidence and explicit decision required';end if;
 if not exists(select 1 from public.healthcare_network_providers p where p.id=p_provider
   and p.approved and p.published and p.active and p.verified_at is not null
   and p.category in ('veterinary_hospital','veterinary_doctor','specialized_treatment','rehabilitation_centre'))
 or not exists(select 1 from public.clinics c where c.id=p_clinic and c.active and c.published and c.verification_status='approved')
 then raise exception 'Both entities must be active, approved and eligible for clinical referral';end if;
 insert into public.healthcare_network_clinic_links(provider_id,clinic_id,verified_by,evidence_note,revoked_at)
 values(p_provider,p_clinic,auth.uid(),btrim(p_evidence),case when p_approve then null else now() end)
 on conflict(provider_id,clinic_id) do update set
 verified_by=excluded.verified_by,evidence_note=excluded.evidence_note,verified_at=now(),
 revoked_at=excluded.revoked_at;
 return true;
end $$;
revoke all on function public.network_review_clinic_link(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.network_review_clinic_link(uuid,uuid,boolean,text) to authenticated;

-- Referrals cannot be created without an independently verified current relationship.
create or replace function public.network_request_referral(
 p_animal uuid,p_source_clinic uuid,p_destination_clinic uuid,p_provider uuid,
 p_reason text,p_hours integer,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); new_id uuid;
begin
 if actor is null or p_confirm is distinct from true or p_hours is null or p_hours not between 1 and 72
 then raise exception 'Explicit signed-in owner consent for 1-72 hours required';end if;
 if p_source_clinic is null or p_destination_clinic is null or p_source_clinic=p_destination_clinic
 or p_reason is null or length(btrim(p_reason)) not between 8 and 600
 then raise exception 'Valid distinct clinics and referral reason required';end if;
 perform 1 from public.customer_animals where id=p_animal and user_id=actor for update;
 if not found then raise exception 'Animal owner access required';end if;
 if not exists(select 1 from public.animal_clinical_consents g where g.animal_id=p_animal
 and g.clinic_id=p_source_clinic and g.owner_id=actor and g.revoked_at is null and g.expires_at>now())
 then raise exception 'Source clinic consent required';end if;
 if not exists(select 1 from public.clinics c where c.id=p_source_clinic
 and c.active and c.published and c.verification_status='approved')
 or not exists(select 1 from public.clinics c where c.id=p_destination_clinic
 and c.active and c.published and c.verification_status='approved')
 then raise exception 'Both clinics must be verified and active';end if;
 if not exists(select 1 from public.healthcare_network_clinic_links l
 join public.healthcare_network_providers p on p.id=l.provider_id
 where l.provider_id=p_provider and l.clinic_id=p_destination_clinic and l.revoked_at is null
 and p.approved and p.published and p.active and p.verified_at is not null
 and p.category in ('veterinary_hospital','veterinary_doctor','specialized_treatment','rehabilitation_centre'))
 then raise exception 'Destination provider must have current independently verified clinic linkage';end if;
 insert into public.healthcare_network_referrals
 (animal_id,owner_id,source_clinic_id,destination_clinic_id,provider_id,reason,expires_at)
 values(p_animal,actor,p_source_clinic,p_destination_clinic,p_provider,btrim(p_reason),
 now()+make_interval(hours=>p_hours)) returning id into new_id;
 return new_id;
end $$;

-- Existing referrals also lose clinician visibility and destination decision rights on link revocation.
create or replace function public.network_referral_can_view(p_referral uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
  select 1 from public.healthcare_network_referrals r
  join public.customer_animals a on a.id=r.animal_id
  join public.clinics source on source.id=r.source_clinic_id
  join public.clinics dest on dest.id=r.destination_clinic_id
  join public.healthcare_network_providers p on p.id=r.provider_id
  join public.healthcare_network_clinic_links l on l.provider_id=r.provider_id
   and l.clinic_id=r.destination_clinic_id and l.revoked_at is null
  where r.id=p_referral and r.owner_id=a.user_id
  and r.revoked_at is null and r.expires_at>now()
  and r.status in ('requested','accepted')
  and source.active and source.published and source.verification_status='approved'
  and dest.active and dest.published and dest.verification_status='approved'
  and p.approved and p.published and p.active and p.verified_at is not null
  and exists(select 1 from public.vetnow_staff s
   where s.user_id=auth.uid() and s.professional_role='veterinarian'
    and s.clinic_id in (r.source_clinic_id,r.destination_clinic_id))
 );
$$;
comment on table public.healthcare_network_clinic_links is
 'Platform administrator independently verifies provider-clinic relationships; no patient information or real-time availability implied.';
