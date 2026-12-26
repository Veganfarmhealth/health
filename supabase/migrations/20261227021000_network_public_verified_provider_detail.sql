-- Feature 17 B-05: public, current, privacy-safe provider details and clinic affiliations.
-- Does not disclose private verification evidence, staff identities, or patient details.
create function public.public_verified_network_provider(p_provider uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare provider public.healthcare_network_providers%rowtype;
 affiliates jsonb;
begin
 if (select auth.uid()) is not null and not health_private.health_account_usable()
 then raise exception 'Restricted account';end if;
 select * into provider from public.healthcare_network_providers p
 where p.id=p_provider and p.approved=true and p.published=true and p.active=true
 and p.verified_at is not null and p.reviewed_by is not null;
 if not found then return jsonb_build_object('available',false);end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'clinic_id',c.id,'clinic_name',c.name,'city',c.city,'state',c.state,
  'address',c.address,'pin_code',c.pin_code,'verified_link_at',l.verified_at
 ) order by c.name,c.id),'[]'::jsonb)
 into affiliates
 from public.healthcare_network_clinic_links l
 join public.clinics c on c.id=l.clinic_id
 where l.provider_id=provider.id and l.revoked_at is null
 and c.active=true and c.published=true and c.verification_status='approved'
 and c.identity_checked_at is not null and c.registration_checked_at is not null
 and c.qualifications_checked_at is not null and c.clinic_checked_at is not null;
 return jsonb_build_object(
  'available',true,'id',provider.id,'name',provider.name,
  'category',provider.category,'description',provider.description,
  'address',provider.address,'city',provider.city,'state',provider.state,
  'pin_code',provider.pin_code,'phone',provider.phone,'website',provider.website,
  'species',provider.species,'capabilities',provider.capabilities,
  'verified_at',provider.verified_at,'verified_clinics',affiliates);
end $body$;
revoke all on function public.public_verified_network_provider(uuid) from public;
grant execute on function public.public_verified_network_provider(uuid) to anon,authenticated;
comment on function public.public_verified_network_provider(uuid) is
 'Approved public provider and currently verified clinic affiliations only. No evidence notes, staff identifiers, private credentials, clinical histories or availability guarantees.';
