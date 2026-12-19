-- Feature 07: separately reviewed street-animal rescue support.
create table public.rescue_support (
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
  rescuer_fee_paise integer check (rescuer_fee_paise >= 0),
  concession_terms text not null default '' check (length(concession_terms) <= 1200),
  public_helpline text not null default '' check (length(public_helpline) <= 40),
  private_notes text not null default '' check (length(private_notes) <= 4000),
  evidence_path text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint rescue_review_pair check ((reviewed_at is null) = (reviewed_by is null))
);
alter table public.rescue_support enable row level security;
revoke all on public.rescue_support from public, anon, authenticated;
grant select, insert, update, delete on public.rescue_support to authenticated;
create policy rescue_support_admin on public.rescue_support for all to authenticated
  using ((select health_private.is_health_admin()))
  with check ((select health_private.is_health_admin()));

create table public.rescue_support_audit (
  id bigint generated always as identity primary key,
  clinic_id uuid not null,
  actor uuid,
  action text not null,
  changed_at timestamptz not null default now(),
  before_record jsonb,
  after_record jsonb
);
alter table public.rescue_support_audit enable row level security;
revoke all on public.rescue_support_audit from public, anon, authenticated;
grant select on public.rescue_support_audit to authenticated;
create policy rescue_support_audit_admin on public.rescue_support_audit for select to authenticated
  using ((select health_private.is_health_admin()));

create function health_private.rescue_support_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    if (new.street_acceptance, new.government_hospital, new.charitable_hospital,
        new.ngo_hospital, new.free_consultation, new.subsidized_treatment,
        new.street_hospitalization, new.animal_transport, new.rescue_helpline,
        new.rescuer_fee_paise, new.concession_terms, new.public_helpline, new.evidence_path)
       is distinct from
       (old.street_acceptance, old.government_hospital, old.charitable_hospital,
        old.ngo_hospital, old.free_consultation, old.subsidized_treatment,
        old.street_hospitalization, old.animal_transport, old.rescue_helpline,
        old.rescuer_fee_paise, old.concession_terms, old.public_helpline, old.evidence_path) then
      new.reviewed_at := null;
      new.reviewed_by := null;
    elsif new.reviewed_at is distinct from old.reviewed_at then
      if new.reviewed_at is not null then
        new.reviewed_at := now();
        new.reviewed_by := auth.uid();
      else
        new.reviewed_by := null;
      end if;
    else
      new.reviewed_by := old.reviewed_by;
    end if;
    new.updated_at := now();
  end if;
  insert into public.rescue_support_audit(clinic_id,actor,action,before_record,after_record)
  values(coalesce(new.clinic_id,old.clinic_id),auth.uid(),tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new,old);
end $$;
revoke all on function health_private.rescue_support_review() from public,anon,authenticated;
create trigger rescue_support_review
before insert or update or delete on public.rescue_support
for each row execute function health_private.rescue_support_review();

-- Publish only reviewed rescue claims, and only for clinics eligible under Trust Passport.
create view public.public_rescue_support with (security_barrier=true) as
select s.clinic_id, s.street_acceptance, s.government_hospital,
  s.charitable_hospital, s.ngo_hospital, s.free_consultation,
  s.subsidized_treatment, s.street_hospitalization, s.animal_transport,
  s.rescue_helpline, s.rescuer_fee_paise, s.concession_terms,
  s.public_helpline, s.reviewed_at
from public.rescue_support s
join public.public_clinics c on c.id=s.clinic_id
where s.reviewed_at is not null and s.reviewed_by is not null;
revoke all on public.public_rescue_support from public, anon, authenticated;
grant select on public.public_rescue_support to anon,authenticated;

-- Extend existing Smart Match / VetNow directory rather than creating independent listings.
create view public.rescue_directory with (security_barrier=true) as
select c.*, r.street_acceptance as rescue_street_acceptance,
  r.government_hospital as rescue_government_hospital,
  r.charitable_hospital as rescue_charitable_hospital,
  r.ngo_hospital as rescue_ngo_hospital,
  r.free_consultation as rescue_free_consultation,
  r.subsidized_treatment as rescue_subsidized_treatment,
  r.street_hospitalization as rescue_street_hospitalization,
  r.animal_transport as rescue_animal_transport,
  r.rescue_helpline as rescue_helpline,
  r.rescuer_fee_paise as rescue_fee_paise,
  r.concession_terms as rescue_terms,
  r.public_helpline as rescue_public_helpline,
  r.reviewed_at as rescue_reviewed_at
from public.smart_directory c
left join public.public_rescue_support r on r.clinic_id=c.id;
revoke all on public.rescue_directory from public, anon, authenticated;
grant select on public.rescue_directory to anon, authenticated;

-- Rescued animals are not automatically added to a customer's permanent pet profile.
alter table public.appointment_requests
  add column rescue_case boolean not null default false,
  add column rescue_species text;
alter table public.appointment_requests
  add constraint rescue_appointment_species_check check (
    (not rescue_case and rescue_species is null)
    or (rescue_case and rescue_species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other'))
  );
