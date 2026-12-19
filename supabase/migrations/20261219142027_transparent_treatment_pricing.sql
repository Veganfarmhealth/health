-- Feature 08: transparent, reviewed indicative treatment prices. No price records are seeded.
create table public.pricing_entries(
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 service_code text not null check(service_code ~ '^[a-z][a-z0-9_]{1,49}$'),
 service_name text not null check(length(btrim(service_name)) between 3 and 120),
 species text[] not null default '{}'::text[],
 price_type text not null check(price_type in ('fixed','range','from','free','quote')),
 price_min_paise integer,
 price_max_paise integer,
 rescuer_min_paise integer,
 rescuer_max_paise integer,
 inclusions text not null default '' check(length(inclusions)<=1200),
 exclusions text not null default '' check(length(exclusions)<=1200),
 concession_terms text not null default '' check(length(concession_terms)<=1200),
 private_notes text not null default '' check(length(private_notes)<=4000),
 evidence_path text,
 is_active boolean not null default true,
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint pricing_amounts_valid check(
  (price_type='quote' and price_min_paise is null and price_max_paise is null)
  or (price_type='free' and price_min_paise=0 and price_max_paise=0)
  or (price_type in ('fixed','from') and price_min_paise between 0 and 100000000 and price_max_paise is null)
  or (price_type='range' and price_min_paise between 0 and 100000000 and price_max_paise between price_min_paise and 100000000)
 ),
 constraint pricing_rescue_valid check(
  ((rescuer_min_paise is null) = (rescuer_max_paise is null))
  and (rescuer_min_paise is null or (rescuer_min_paise between 0 and 100000000 and rescuer_max_paise between rescuer_min_paise and 100000000))
 ),
 constraint pricing_review_pair check((reviewed_at is null)=(reviewed_by is null)),
 constraint pricing_species_known check(species <@ array['Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other']::text[])
);
create index pricing_clinic_review_idx on public.pricing_entries(clinic_id,reviewed_at) where is_active;
create index pricing_service_idx on public.pricing_entries(service_code,clinic_id);
alter table public.pricing_entries enable row level security;
revoke all on public.pricing_entries from public,anon,authenticated;
grant select,insert,update,delete on public.pricing_entries to authenticated;
create policy pricing_staff_select on public.pricing_entries for select to authenticated
 using(health_private.can_schedule(clinic_id));
create policy pricing_staff_insert on public.pricing_entries for insert to authenticated
 with check(health_private.can_schedule(clinic_id));
create policy pricing_staff_update on public.pricing_entries for update to authenticated
 using(health_private.can_schedule(clinic_id)) with check(health_private.can_schedule(clinic_id));
create policy pricing_admin_delete on public.pricing_entries for delete to authenticated
 using((select health_private.is_health_admin()));

create table public.pricing_audit(
 id bigint generated always as identity primary key, clinic_id uuid not null,
 entry_id uuid, actor uuid, action text not null, changed_at timestamptz not null default now(),
 before_record jsonb, after_record jsonb
);
alter table public.pricing_audit enable row level security;
revoke all on public.pricing_audit from public,anon,authenticated;
grant select on public.pricing_audit to authenticated;
create policy pricing_audit_admin on public.pricing_audit for select to authenticated
 using((select health_private.is_health_admin()));

-- Only approved, non-sensitive fields are copied to a publicly readable RLS-protected table.
create table public.pricing_public(
 id uuid primary key,
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 service_code text not null, service_name text not null, species text[] not null,
 price_type text not null, price_min_paise integer,price_max_paise integer,
 rescuer_min_paise integer,rescuer_max_paise integer,
 inclusions text not null,exclusions text not null,concession_terms text not null,
 reviewed_at timestamptz not null, updated_at timestamptz not null
);
create index pricing_public_search_idx on public.pricing_public(service_code,clinic_id);
alter table public.pricing_public enable row level security;
revoke all on public.pricing_public from public,anon,authenticated;
grant select on public.pricing_public to anon,authenticated;
create policy pricing_public_eligible on public.pricing_public for select to anon,authenticated
 using(exists(select 1 from public.public_clinics c where c.id=clinic_id));

create function health_private.pricing_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.reviewed_at:=null;new.reviewed_by:=null;new.updated_at:=now();
 elsif tg_op='UPDATE' then
   if new.clinic_id is distinct from old.clinic_id then
      raise exception 'Cannot transfer a pricing record to another clinic';
   end if;
   if (new.service_code,new.service_name,new.species,new.price_type,new.price_min_paise,
       new.price_max_paise,new.rescuer_min_paise,new.rescuer_max_paise,new.inclusions,
       new.exclusions,new.concession_terms,new.evidence_path,new.is_active) is distinct from
      (old.service_code,old.service_name,old.species,old.price_type,old.price_min_paise,
       old.price_max_paise,old.rescuer_min_paise,old.rescuer_max_paise,old.inclusions,
       old.exclusions,old.concession_terms,old.evidence_path,old.is_active) then
       new.reviewed_at:=null;new.reviewed_by:=null;
   elsif new.reviewed_at is distinct from old.reviewed_at then
       if not health_private.is_health_admin() then raise exception 'Administrator review required';end if;
       if new.reviewed_at is not null then
         if not new.is_active then raise exception 'Disabled prices cannot be approved';end if;
         new.reviewed_at:=now();new.reviewed_by:=auth.uid();
       else new.reviewed_by:=null;end if;
   else new.reviewed_at:=old.reviewed_at;new.reviewed_by:=old.reviewed_by;
   end if;
   new.updated_at:=now();
 end if;
 insert into public.pricing_audit(clinic_id,entry_id,actor,action,before_record,after_record)
 values(coalesce(new.clinic_id,old.clinic_id),coalesce(new.id,old.id),auth.uid(),tg_op,
   case when tg_op<>'INSERT' then to_jsonb(old) end,
   case when tg_op<>'DELETE' then to_jsonb(new) end);
 return coalesce(new,old);
end $$;
revoke all on function health_private.pricing_review() from public,anon,authenticated;
create trigger pricing_review_before before insert or update or delete on public.pricing_entries
 for each row execute function health_private.pricing_review();

create function health_private.pricing_publish() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  delete from public.pricing_public where id=old.id;
 elsif new.is_active and new.reviewed_at is not null and new.reviewed_by is not null then
  insert into public.pricing_public(id,clinic_id,service_code,service_name,species,
    price_type,price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,
    inclusions,exclusions,concession_terms,reviewed_at,updated_at)
  values(new.id,new.clinic_id,new.service_code,new.service_name,new.species,
    new.price_type,new.price_min_paise,new.price_max_paise,new.rescuer_min_paise,new.rescuer_max_paise,
    new.inclusions,new.exclusions,new.concession_terms,new.reviewed_at,new.updated_at)
  on conflict(id) do update set
   clinic_id=excluded.clinic_id,service_code=excluded.service_code,
   service_name=excluded.service_name,species=excluded.species,
   price_type=excluded.price_type,price_min_paise=excluded.price_min_paise,
   price_max_paise=excluded.price_max_paise,rescuer_min_paise=excluded.rescuer_min_paise,
   rescuer_max_paise=excluded.rescuer_max_paise,inclusions=excluded.inclusions,
   exclusions=excluded.exclusions,concession_terms=excluded.concession_terms,
   reviewed_at=excluded.reviewed_at,updated_at=excluded.updated_at;
 else delete from public.pricing_public where id=new.id;
 end if;
 return null;
end $$;
revoke all on function health_private.pricing_publish() from public,anon,authenticated;
create trigger pricing_publish_after after insert or update or delete on public.pricing_entries
 for each row execute function health_private.pricing_publish();

create view public.public_treatment_pricing with (security_invoker=true,security_barrier=true) as
select p.id,p.clinic_id,p.service_code,p.service_name,p.species,p.price_type,
 p.price_min_paise,p.price_max_paise,p.rescuer_min_paise,p.rescuer_max_paise,
 p.inclusions,p.exclusions,p.concession_terms,p.reviewed_at,p.updated_at
from public.pricing_public p join public.public_clinics c on c.id=p.clinic_id;
revoke all on public.public_treatment_pricing from public,anon,authenticated;
grant select on public.public_treatment_pricing to anon,authenticated;

create table public.pricing_reports(
 id uuid primary key default gen_random_uuid(),
 pricing_id uuid not null references public.pricing_entries(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 reporter uuid not null default auth.uid() references auth.users(id),
 details text not null check(length(btrim(details)) between 10 and 2000),
 status text not null default 'pending' check(status in ('pending','reviewed','resolved')),
 created_at timestamptz not null default now()
);
alter table public.pricing_reports enable row level security;
revoke all on public.pricing_reports from public,anon,authenticated;
grant select,insert,update(status) on public.pricing_reports to authenticated;
create policy price_reports_customer_insert on public.pricing_reports for insert to authenticated
 with check(reporter=(select auth.uid()) and status='pending' and exists(
   select 1 from public.public_treatment_pricing p where p.id=pricing_id and p.clinic_id=pricing_reports.clinic_id
 ));
create policy price_reports_customer_read on public.pricing_reports for select to authenticated
 using(reporter=(select auth.uid()) or (select health_private.is_health_admin()));
create policy price_reports_admin_update on public.pricing_reports for update to authenticated
 using((select health_private.is_health_admin())) with check((select health_private.is_health_admin()));
