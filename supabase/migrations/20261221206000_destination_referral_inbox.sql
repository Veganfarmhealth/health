-- Phase 11 Feature 17: isolated destination-veterinarian inbox and live consent checks.
-- Deliberately never returns medical records, document locations or medical grants.
-- The original owner-to-source-clinic clinical-care consent must remain in force.
create or replace function public.network_referral_can_view(p_referral uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
   select 1 from public.healthcare_network_referrals r
   join public.customer_animals a on a.id=r.animal_id
   join public.clinics source on source.id=r.source_clinic_id
   join public.clinics dest on dest.id=r.destination_clinic_id
   join public.healthcare_network_providers p on p.id=r.provider_id
   join public.healthcare_network_clinic_links l on l.provider_id=r.provider_id
      and l.clinic_id=r.destination_clinic_id and l.revoked_at is null
   where r.id=p_referral
      and r.owner_id=a.user_id
      and r.revoked_at is null and r.expires_at>now()
      and r.status in ('requested','accepted')
      and source.active and source.published and source.verification_status='approved'
      and dest.active and dest.published and dest.verification_status='approved'
      and p.approved and p.published and p.active and p.verified_at is not null
      and exists(
        select 1 from public.animal_clinical_consents consent
        where consent.animal_id=r.animal_id and consent.owner_id=r.owner_id
        and consent.clinic_id=r.source_clinic_id
        and consent.revoked_at is null and consent.expires_at>now()
      )
      and exists(
        select 1 from public.vetnow_staff staff
        where staff.user_id=auth.uid() and staff.professional_role='veterinarian'
        and staff.clinic_id in (r.source_clinic_id,r.destination_clinic_id)
      )
 );
$$;
-- Revoke then explicitly re-grant, even after CREATE OR REPLACE.
revoke all on function public.network_referral_can_view(uuid) from public,anon;
grant execute on function public.network_referral_can_view(uuid) to authenticated;

-- Explicit destination-only query; source clinicians, receptionists and platform
-- admins have no special inbox visibility unless assigned as destination vets.
create function public.network_destination_inbox(p_clinic uuid)
returns table(
 referral_id uuid,animal_name text,source_clinic_name text,
 provider_name text,reason text,status text,
 created_at timestamptz,expires_at timestamptz
)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_clinic is null
 or not exists(
   select 1 from public.vetnow_staff s
   where s.user_id=auth.uid() and s.clinic_id=p_clinic
     and s.professional_role='veterinarian'
 )
 then raise exception 'Assigned destination veterinarian required';end if;
 return query
 select r.id,a.name,src.name,p.name,r.reason,r.status,r.created_at,r.expires_at
 from public.healthcare_network_referrals r
 join public.customer_animals a on a.id=r.animal_id and a.user_id=r.owner_id
 join public.clinics src on src.id=r.source_clinic_id
 join public.healthcare_network_providers p on p.id=r.provider_id
 where r.destination_clinic_id=p_clinic
 and r.revoked_at is null and r.expires_at>now()
 and r.status in ('requested','accepted')
 and public.network_referral_can_view(r.id)
 order by r.created_at desc limit 100;
end $$;
revoke all on function public.network_destination_inbox(uuid) from public,anon;
grant execute on function public.network_destination_inbox(uuid) to authenticated;
comment on function public.network_destination_inbox(uuid) is
'Owner-consented coordination only; accessible to currently assigned destination vets, never exposes clinical documents. Expiry, link/staff/clinic revocations and source-care-consent withdrawal hide rows immediately on refresh. Past copied text cannot be clawed back.';
