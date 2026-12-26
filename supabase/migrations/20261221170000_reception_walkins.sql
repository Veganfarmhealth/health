-- Feature 11 Stage 1C: authorized, auditable and duplicate-safe clinic walk-ins.
-- Not an appointment: deliberately avoids slot, patient owner and booking lifecycle.
create table public.reception_walkins(
 id uuid primary key default extensions.gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 registered_by uuid not null references auth.users(id),
 kind text not null check(kind in ('pet_owner','street_rescuer')),
 animal_species text not null check(animal_species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other')),
 animal_label text not null check(length(btrim(animal_label)) between 2 and 80),
 arrival_note text check(arrival_note is null or length(arrival_note)<=300),
 client_nonce uuid not null,
 registered_at timestamptz not null default now(),
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 unique(clinic_id,client_nonce)
);
create index reception_walkins_clinic_time on public.reception_walkins(clinic_id,registered_at desc);
alter table public.reception_walkins enable row level security;
revoke all on public.reception_walkins from public,anon,authenticated;
grant select on public.reception_walkins to authenticated;
create policy reception_walkins_scoped_read on public.reception_walkins for select to authenticated
using(health_private.can_operate(clinic_id,'appointment'));
create function public.register_reception_walkin(
 p_clinic_id uuid,p_kind text,p_species text,p_animal_label text,p_note text,p_client_nonce uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare found_id uuid;
begin
 if auth.uid() is null or p_clinic_id is null or p_client_nonce is null then
  raise exception 'Authenticated staff, clinic and idempotency key required';
 end if;
 if not health_private.can_operate(p_clinic_id,'appointment') then
  raise exception 'Clinic reception permission required';
 end if;
 if p_kind is null or p_kind not in ('pet_owner','street_rescuer')
   or p_species is null or p_species not in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other')
   or p_animal_label is null or length(btrim(p_animal_label)) not between 2 and 80
   or (p_note is not null and length(p_note)>300) then
  raise exception 'Invalid walk-in intake';
 end if;
 insert into public.reception_walkins(clinic_id,registered_by,kind,animal_species,animal_label,arrival_note,client_nonce)
 values(p_clinic_id,auth.uid(),p_kind,p_species,btrim(p_animal_label),nullif(btrim(coalesce(p_note,'')),''),p_client_nonce)
 on conflict (clinic_id,client_nonce) do nothing returning id into found_id;
 if found_id is null then
  select w.id into found_id from public.reception_walkins w where w.clinic_id=p_clinic_id and w.client_nonce=p_client_nonce
    and w.registered_by=auth.uid() and w.kind=p_kind and w.animal_species=p_species
    and w.animal_label=btrim(p_animal_label) and w.arrival_note is not distinct from nullif(btrim(coalesce(p_note,'')),'');
  if found_id is null then raise exception 'Idempotency key already used with different details or staff'; end if;
 end if;
 return found_id;
end $$;
revoke all on function public.register_reception_walkin(uuid,text,text,text,text,uuid) from public,anon;
grant execute on function public.register_reception_walkin(uuid,text,text,text,text,uuid) to authenticated;
