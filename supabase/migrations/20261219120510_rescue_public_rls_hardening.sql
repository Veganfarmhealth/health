-- Feature 07 security hardening: public read model, with private claims kept admin-only.
-- Avoid SECURITY DEFINER public rescue views by copying only reviewed, public-safe columns.
create table public.rescue_public_claims (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  street_acceptance boolean,
  government_hospital boolean,
  charitable_hospital boolean,
  ngo_hospital boolean,
  free_consultation boolean,
  subsidized_treatment boolean,
  street_hospitalization boolean,
  animal_transport boolean,
  rescue_helpline boolean,
  rescuer_fee_paise integer,
  concession_terms text not null default '',
  public_helpline text not null default '',
  reviewed_at timestamptz not null
);
alter table public.rescue_public_claims enable row level security;
revoke all on public.rescue_public_claims from public,anon,authenticated;
grant select on public.rescue_public_claims to anon, authenticated;
create policy public_read_reviewed_rescue_claims on public.rescue_public_claims
for select to anon,authenticated using (
  exists(select 1 from public.public_clinics c where c.id=clinic_id)
);

-- The private trigger is called only by database changes, never directly from the Data API.
create function health_private.publish_reviewed_rescue_support() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   delete from public.rescue_public_claims where clinic_id=old.clinic_id;
 elsif new.reviewed_at is not null and new.reviewed_by is not null then
   insert into public.rescue_public_claims(
    clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
    free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
    rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at
   ) values (
    new.clinic_id,new.street_acceptance,new.government_hospital,new.charitable_hospital,
    new.ngo_hospital,new.free_consultation,new.subsidized_treatment,new.street_hospitalization,
    new.animal_transport,new.rescue_helpline,new.rescuer_fee_paise,new.concession_terms,
    new.public_helpline,new.reviewed_at
   )
   on conflict(clinic_id) do update set
    street_acceptance=excluded.street_acceptance,
    government_hospital=excluded.government_hospital,
    charitable_hospital=excluded.charitable_hospital,
    ngo_hospital=excluded.ngo_hospital,
    free_consultation=excluded.free_consultation,
    subsidized_treatment=excluded.subsidized_treatment,
    street_hospitalization=excluded.street_hospitalization,
    animal_transport=excluded.animal_transport,
    rescue_helpline=excluded.rescue_helpline,
    rescuer_fee_paise=excluded.rescuer_fee_paise,
    concession_terms=excluded.concession_terms,
    public_helpline=excluded.public_helpline,
    reviewed_at=excluded.reviewed_at;
 else
   delete from public.rescue_public_claims where clinic_id=new.clinic_id;
 end if;
 return null;
end $$;
revoke all on function health_private.publish_reviewed_rescue_support() from public,anon,authenticated;
create trigger publish_reviewed_rescue_support
after insert or update or delete on public.rescue_support
for each row execute function health_private.publish_reviewed_rescue_support();

-- Include existing independently reviewed claims, without altering original records.
insert into public.rescue_public_claims
 (clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
 free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
 rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at)
select clinic_id,street_acceptance,government_hospital,charitable_hospital,ngo_hospital,
 free_consultation,subsidized_treatment,street_hospitalization,animal_transport,
 rescue_helpline,rescuer_fee_paise,concession_terms,public_helpline,reviewed_at
from public.rescue_support
where reviewed_at is not null and reviewed_by is not null
on conflict (clinic_id) do nothing;

-- Identical public column contract; now only invoker permissions and an RLS-protected read model.
create or replace view public.public_rescue_support
with (security_barrier=true,security_invoker=true) as
select s.clinic_id,s.street_acceptance,s.government_hospital,
 s.charitable_hospital,s.ngo_hospital,s.free_consultation,
 s.subsidized_treatment,s.street_hospitalization,s.animal_transport,
 s.rescue_helpline,s.rescuer_fee_paise,s.concession_terms,
 s.public_helpline,s.reviewed_at
from public.rescue_public_claims s
join public.public_clinics c on c.id=s.clinic_id;
alter view public.rescue_directory set (security_invoker=true);
