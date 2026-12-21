-- Phase 7 Feature 13: signed-in patient-specific clinical authorization and recovery.
-- No diagnosis is generated. Only a clinic-assigned veterinarian authors an official record.
-- Each clinical encounter is tied to the current animal owner and an explicit time-bound clinic consent.
create table public.animal_clinical_consents (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 granted_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 unique(animal_id,clinic_id),
 check(expires_at>granted_at),
 check(expires_at<=granted_at+interval '30 days')
);
alter table public.animal_clinical_consents enable row level security;
revoke all on public.animal_clinical_consents from public,anon,authenticated;
grant select on public.animal_clinical_consents to authenticated;
create policy clinical_consents_owner_read on public.animal_clinical_consents for select to authenticated
using(owner_id=(select auth.uid()) and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=(select auth.uid())));
create policy clinical_consents_clinic_read on public.animal_clinical_consents for select to authenticated
using(revoked_at is null and expires_at>now() and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=owner_id)
 and exists(select 1 from public.vetnow_staff s where s.clinic_id=animal_clinical_consents.clinic_id and s.user_id=(select auth.uid()) and s.professional_role='veterinarian'));
create function public.authorize_animal_clinical_care(p_animal uuid,p_clinic uuid,p_hours integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner uuid:=auth.uid(); consent uuid;
begin
 if owner is null or p_hours is null or p_hours not between 1 and 168 then raise exception '1-168 hours of explicit animal-care consent required';end if;
 perform 1 from public.customer_animals a where a.id=p_animal and a.user_id=owner for update;
 if not found then raise exception 'Current verified animal account owner required';end if;
 if not exists(select 1 from public.clinics c where c.id=p_clinic and c.active and c.published and c.verification_status='approved') then raise exception 'Verified active veterinary clinic required';end if;
 insert into public.animal_clinical_consents(animal_id,owner_id,clinic_id,expires_at)
 values(p_animal,owner,p_clinic,now()+make_interval(hours=>p_hours))
 on conflict(animal_id,clinic_id) do update set owner_id=excluded.owner_id,granted_at=now(),expires_at=excluded.expires_at,revoked_at=null
 returning id into consent;
 return consent;
end $$;
create function public.revoke_animal_clinical_care(p_consent uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 update public.animal_clinical_consents g set revoked_at=now()
 where g.id=p_consent and g.owner_id=auth.uid() and g.revoked_at is null
 and exists(select 1 from public.customer_animals a where a.id=g.animal_id and a.user_id=auth.uid());
 if not found then raise exception 'Not the current consenting animal owner';end if;
 return true;
end $$;
-- Helper executes behind invoker checks, without broad read grants to patients.
create function public.vfh_vet_has_care_consent(p_animal uuid,p_clinic uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select (select auth.uid()) is not null and exists(
 select 1 from public.animal_clinical_consents g
 join public.customer_animals a on a.id=g.animal_id
 join public.clinics c on c.id=g.clinic_id
 join public.vetnow_staff s on s.clinic_id=g.clinic_id
 where g.animal_id=p_animal and g.clinic_id=p_clinic and
 g.owner_id=a.user_id and g.revoked_at is null and g.expires_at>now()
 and c.active and c.published and c.verification_status='approved'
 and s.user_id=(select auth.uid()) and s.professional_role='veterinarian'
 );
$$;
create table public.animal_clinical_timeline (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 author_vet_id uuid not null references auth.users(id),
 encounter_kind text not null check(encounter_kind in ('consultation','treatment','prescription','vaccination','diagnostic','surgery','hospitalization','follow_up')),
 clinical_note text not null check(length(btrim(clinical_note)) between 2 and 2500),
 follow_up_at timestamptz,
 created_at timestamptz not null default now(),
 check(follow_up_at is null or follow_up_at>created_at)
);
create index animal_clinical_timeline_by_animal on public.animal_clinical_timeline(animal_id,created_at desc);
alter table public.animal_clinical_timeline enable row level security;
revoke all on public.animal_clinical_timeline from public,anon,authenticated;
grant select on public.animal_clinical_timeline to authenticated;
create policy clinical_timeline_owner_view on public.animal_clinical_timeline for select to authenticated
using(exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=(select auth.uid())));
create policy clinical_timeline_vet_view on public.animal_clinical_timeline for select to authenticated
using(public.vfh_vet_has_care_consent(animal_id,clinic_id));
-- The only write path is the audited security definer with current role and explicit consent.
create function public.record_veterinary_encounter(p_animal uuid,p_clinic uuid,p_kind text,p_note text,p_follow_up timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare doc_id uuid;
begin
 if not public.vfh_vet_has_care_consent(p_animal,p_clinic) then raise exception 'Current owner consent and assigned veterinarian required';end if;
 if p_kind is null or p_kind not in ('consultation','treatment','prescription','vaccination','diagnostic','surgery','hospitalization','follow_up')
 or p_note is null or length(btrim(p_note)) not between 2 and 2500
 or (p_follow_up is not null and p_follow_up<=now()) then raise exception 'Invalid veterinarian-authored timeline entry';end if;
 insert into public.animal_clinical_timeline(animal_id,clinic_id,author_vet_id,encounter_kind,clinical_note,follow_up_at)
 values(p_animal,p_clinic,auth.uid(),p_kind,btrim(p_note),p_follow_up) returning id into doc_id;
 return doc_id;
end $$;
-- Owner/caregiver daily recovery progress is explicitly an observation, never a medical diagnosis.
create table public.animal_recovery_updates (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 author_id uuid not null references auth.users(id),
 appetite text check(appetite in ('normal','reduced','none','unknown')),
 activity text check(activity in ('normal','reduced','immobile','unknown')),
 symptoms text check(symptoms is null or length(symptoms)<=600),
 note text check(note is null or length(note)<=600),
 created_at timestamptz not null default now(),
 check(appetite is not null or activity is not null or nullif(btrim(coalesce(symptoms,'')),'') is not null)
);
create index animal_recovery_animal_time on public.animal_recovery_updates(animal_id,created_at desc);
alter table public.animal_recovery_updates enable row level security;
revoke all on public.animal_recovery_updates from public,anon,authenticated;
grant select on public.animal_recovery_updates to authenticated;
create policy recovery_owner_read on public.animal_recovery_updates for select to authenticated
using(exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=(select auth.uid())));
create policy recovery_vet_read on public.animal_recovery_updates for select to authenticated
using(exists(select 1 from public.animal_clinical_consents g where g.animal_id=animal_recovery_updates.animal_id
and public.vfh_vet_has_care_consent(g.animal_id,g.clinic_id)));
create function public.record_animal_recovery(p_animal uuid,p_appetite text,p_activity text,p_symptoms text,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare entry_id uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.customer_animals a where a.id=p_animal and a.user_id=auth.uid()) then
 raise exception 'Current animal account owner required';end if;
 if (p_appetite is null and p_activity is null and nullif(btrim(coalesce(p_symptoms,'')),'') is null)
 or (p_appetite is not null and p_appetite not in ('normal','reduced','none','unknown'))
 or (p_activity is not null and p_activity not in ('normal','reduced','immobile','unknown'))
 or length(coalesce(p_symptoms,''))>600 or length(coalesce(p_note,''))>600
 then raise exception 'Invalid recovery observation';end if;
 insert into public.animal_recovery_updates(animal_id,author_id,appetite,activity,symptoms,note)
 values(p_animal,auth.uid(),p_appetite,p_activity,nullif(btrim(p_symptoms),''),nullif(btrim(p_note),''))
 returning id into entry_id;
 return entry_id;
end $$;
-- No privilege to change the author after insertion or to forge existing entries.
revoke all on function public.authorize_animal_clinical_care(uuid,uuid,integer) from public,anon;
revoke all on function public.revoke_animal_clinical_care(uuid) from public,anon;
revoke all on function public.vfh_vet_has_care_consent(uuid,uuid) from public,anon;
revoke all on function public.record_veterinary_encounter(uuid,uuid,text,text,timestamptz) from public,anon;
revoke all on function public.record_animal_recovery(uuid,text,text,text,text) from public,anon;
grant execute on function public.authorize_animal_clinical_care(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_animal_clinical_care(uuid) to authenticated;
grant execute on function public.vfh_vet_has_care_consent(uuid,uuid) to authenticated;
grant execute on function public.record_veterinary_encounter(uuid,uuid,text,text,timestamptz) to authenticated;
grant execute on function public.record_animal_recovery(uuid,text,text,text,text) to authenticated;
comment on table public.animal_clinical_timeline is 'Veterinarian authored append-only clinical entries with per-animal active owner consent, not automatically generated.';
comment on table public.animal_recovery_updates is 'Owner-reported recovery observations, not clinician diagnosis or prescription. Rescue-animal caregiver sharing requires a separate verified custody grant.';
