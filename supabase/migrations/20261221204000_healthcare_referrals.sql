-- Phase 9: consent-bound Feature 17 provider referral workflow.
-- A network listing is never authorization to inspect patient information.
create table public.healthcare_network_referrals (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 source_clinic_id uuid not null references public.clinics(id),
 destination_clinic_id uuid not null references public.clinics(id),
 provider_id uuid not null references public.healthcare_network_providers(id),
 reason text not null check(length(btrim(reason)) between 8 and 600),
 status text not null default 'requested' check(status in ('requested','accepted','declined','cancelled')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 decided_at timestamptz,
 decided_by uuid references auth.users(id),
 check(source_clinic_id<>destination_clinic_id),
 check(expires_at>created_at and expires_at<=created_at+interval '72 hours')
);
create index healthcare_referral_owner_idx on public.healthcare_network_referrals(owner_id,created_at desc);
create index healthcare_referral_destination_idx on public.healthcare_network_referrals(destination_clinic_id,created_at desc);
alter table public.healthcare_network_referrals enable row level security;
revoke all on public.healthcare_network_referrals from public,anon,authenticated;
grant select on public.healthcare_network_referrals to authenticated;
-- SECURITY DEFINER helper deliberately excludes clinical notes and private document paths.
create function public.network_referral_can_view(p_referral uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
  select 1 from public.healthcare_network_referrals r
  join public.customer_animals a on a.id=r.animal_id
  join public.clinics source on source.id=r.source_clinic_id
  join public.clinics dest on dest.id=r.destination_clinic_id
  join public.healthcare_network_providers p on p.id=r.provider_id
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
revoke all on function public.network_referral_can_view(uuid) from public,anon;
grant execute on function public.network_referral_can_view(uuid) to authenticated;
create policy referral_owner_read on public.healthcare_network_referrals
 for select to authenticated using(owner_id=(select auth.uid())
 and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=(select auth.uid())));
create policy referral_clinician_read on public.healthcare_network_referrals
 for select to authenticated using(public.network_referral_can_view(id));
-- Owner chooses destination clinic, verified provider and explicit limited-scope referral.
-- Source clinic must already hold separate veterinarian-care consent.
create function public.network_request_referral(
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
 if not exists(select 1 from public.healthcare_network_providers p
  where p.id=p_provider and p.approved and p.published and p.active
  and p.verified_at is not null and p.reviewed_by is not null
  and p.category in ('veterinary_hospital','veterinary_doctor','specialized_treatment','rehabilitation_centre'))
 then raise exception 'Active reviewed clinical provider required';end if;
 -- No matching provider-clinic link is assumed: this table records a proposed referral,
 -- not a verified provider-clinic partnership. The destination independently accepts.
 insert into public.healthcare_network_referrals
 (animal_id,owner_id,source_clinic_id,destination_clinic_id,provider_id,reason,expires_at)
 values(p_animal,actor,p_source_clinic,p_destination_clinic,p_provider,btrim(p_reason),
 now()+make_interval(hours=>p_hours)) returning id into new_id;
 return new_id;
end $$;
create function public.network_decide_referral(p_referral uuid,p_accept boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.healthcare_network_referrals%rowtype;
begin
 if auth.uid() is null or p_accept is null then raise exception 'Authenticated clinical decision required';end if;
 select * into r from public.healthcare_network_referrals where id=p_referral for update;
 if not found or r.status<>'requested' or r.revoked_at is not null or r.expires_at<=now()
 or not public.network_referral_can_view(p_referral)
 then raise exception 'Active authorized referral required';end if;
 if not exists(select 1 from public.vetnow_staff s
  where s.clinic_id=r.destination_clinic_id and s.user_id=auth.uid() and s.professional_role='veterinarian')
 then raise exception 'Assigned destination veterinarian required';end if;
 update public.healthcare_network_referrals set
 status=case when p_accept then 'accepted' else 'declined' end,
 decided_at=now(),decided_by=auth.uid() where id=p_referral;
 return true;
end $$;
create function public.network_revoke_referral(p_referral uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Authentication required';end if;
 update public.healthcare_network_referrals r set status='cancelled',revoked_at=now()
 where r.id=p_referral and r.owner_id=actor and r.revoked_at is null
 and exists(select 1 from public.customer_animals a where a.id=r.animal_id and a.user_id=actor);
 if not found then raise exception 'Current owner authorization required';end if;
 return true;
end $$;
-- Views intentionally do not include clinical notes, document grants or storage paths.
-- Referral acceptance is coordination only; medical file access requires a separate grant.
revoke all on function public.network_request_referral(uuid,uuid,uuid,uuid,text,integer,boolean) from public,anon;
revoke all on function public.network_decide_referral(uuid,boolean) from public,anon;
revoke all on function public.network_revoke_referral(uuid) from public,anon;
grant execute on function public.network_request_referral(uuid,uuid,uuid,uuid,text,integer,boolean) to authenticated;
grant execute on function public.network_decide_referral(uuid,boolean) to authenticated;
grant execute on function public.network_revoke_referral(uuid) to authenticated;
comment on table public.healthcare_network_referrals is
 'Time-limited consent-bound clinic referral proposals. No patient clinical content or document access is transferred.';
