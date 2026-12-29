-- Clinical A Feature 13: atomically authored, immutable structured prescription details.
-- This records a human veterinarian's decisions. It never generates dosing advice.
create table public.animal_veterinary_prescriptions (
 id uuid primary key default extensions.gen_random_uuid(),
 encounter_id uuid not null unique references public.animal_clinical_timeline(id) on delete cascade,
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 author_vet_id uuid not null references auth.users(id),
 medicine_label text not null check(length(btrim(medicine_label)) between 2 and 120),
 clinician_directions text not null check(length(btrim(clinician_directions)) between 10 and 1000),
 caution_note text check(caution_note is null or length(btrim(caution_note)) between 2 and 600),
 authored_at timestamptz not null default now()
);
create index animal_veterinary_prescriptions_animal_order
 on public.animal_veterinary_prescriptions(animal_id,authored_at desc);
alter table public.animal_veterinary_prescriptions enable row level security;
revoke all on public.animal_veterinary_prescriptions from public,anon,authenticated;
grant select on public.animal_veterinary_prescriptions to authenticated;
create policy prescription_current_owner_read
 on public.animal_veterinary_prescriptions for select to authenticated
 using(health_private.health_account_usable() and exists(
  select 1 from public.customer_animals a
  where a.id=animal_id and a.user_id=(select auth.uid())));
create policy prescription_current_consented_vet_read
 on public.animal_veterinary_prescriptions for select to authenticated
 using(health_private.health_account_usable() and
       public.vfh_vet_has_care_consent(animal_id,clinic_id));

-- A single transaction creates the clinical note plus its corresponding
-- prescription details. No partially committed or client-forged prescriptions.
create function public.issue_veterinary_prescription(
 p_animal uuid,p_clinic uuid,p_medicine text,p_directions text,
 p_cautions text,p_follow_up timestamptz)
returns uuid language plpgsql security definer set search_path='' as $body$
declare encounter uuid;
begin
 if not health_private.health_account_usable() or
    not public.vfh_vet_has_care_consent(p_animal,p_clinic) then
  raise exception 'Currently authorized veterinarian and owner consent required';
 end if;
 if p_medicine is null or length(btrim(p_medicine)) not between 2 and 120
    or p_directions is null or length(btrim(p_directions)) not between 10 and 1000
    or (p_cautions is not null and length(btrim(p_cautions)) not between 2 and 600)
    or (p_follow_up is not null and p_follow_up<=now()) then
  raise exception 'Valid clinician-authored prescription fields required';
 end if;
 insert into public.animal_clinical_timeline
   (animal_id,clinic_id,author_vet_id,encounter_kind,clinical_note,follow_up_at)
 values(p_animal,p_clinic,(select auth.uid()),'prescription',
   'Clinician-authored prescription: '||btrim(p_medicine),p_follow_up)
 returning id into encounter;
 insert into public.animal_veterinary_prescriptions
  (encounter_id,animal_id,clinic_id,author_vet_id,
   medicine_label,clinician_directions,caution_note)
 values(encounter,p_animal,p_clinic,(select auth.uid()),btrim(p_medicine),
        btrim(p_directions),nullif(btrim(p_cautions),''));
 return encounter;
end $body$;
revoke all on function public.issue_veterinary_prescription(uuid,uuid,text,text,text,timestamptz)
 from public,anon;
grant execute on function public.issue_veterinary_prescription(uuid,uuid,text,text,text,timestamptz)
 to authenticated;
comment on table public.animal_veterinary_prescriptions is
 'Append-only, veterinarian-authored structured prescriptions. Consent, live clinic verification and account status enforced on each read/write. No patient data in QR.';
