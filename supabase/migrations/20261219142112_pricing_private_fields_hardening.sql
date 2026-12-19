-- Feature 08 hardening: protect administrator-only notes and evidence even from assigned clinic staff.
-- Existing pricing entries are preserved; legacy sensitive columns are not granted to Data API users.
create table public.pricing_private_reviews (
 entry_id uuid primary key references public.pricing_entries(id) on delete cascade,
 private_notes text not null default '' check(length(private_notes)<=4000),
 evidence_path text,
 updated_at timestamptz not null default now()
);
alter table public.pricing_private_reviews enable row level security;
revoke all on public.pricing_private_reviews from public,anon,authenticated;
grant select,insert,update,delete on public.pricing_private_reviews to authenticated;
create policy pricing_private_admin on public.pricing_private_reviews for all to authenticated
 using((select health_private.is_health_admin()))
 with check((select health_private.is_health_admin()));

-- Deny blanket column access to private notes, evidence paths and reviewer identity.
revoke all on public.pricing_entries from authenticated;
grant select (id,clinic_id,service_code,service_name,species,price_type,
 price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,
 exclusions,concession_terms,is_active,reviewed_at,updated_at,created_at)
on public.pricing_entries to authenticated;
grant insert (id,clinic_id,service_code,service_name,species,price_type,
 price_min_paise,price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,
 exclusions,concession_terms,is_active)
on public.pricing_entries to authenticated;
grant update (service_code,service_name,species,price_type,price_min_paise,
 price_max_paise,rescuer_min_paise,rescuer_max_paise,inclusions,exclusions,
 concession_terms,is_active,reviewed_at)
on public.pricing_entries to authenticated;
grant delete on public.pricing_entries to authenticated;

-- Evidence changes invalidate any previous public price approval.
create function health_private.pricing_private_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.updated_at:=now();
 elsif tg_op='UPDATE' then
   new.updated_at:=now();
 end if;
 return new;
end $$;
revoke all on function health_private.pricing_private_change() from public,anon,authenticated;
create trigger pricing_private_timestamp before insert or update on public.pricing_private_reviews
 for each row execute function health_private.pricing_private_change();

create function health_private.pricing_evidence_revoke() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 target:=coalesce(new.entry_id,old.entry_id);
 if tg_op='DELETE' or tg_op='INSERT' or
   (new.evidence_path is distinct from old.evidence_path) then
   update public.pricing_entries set reviewed_at=null where id=target and reviewed_at is not null;
 end if;
 return null;
end $$;
revoke all on function health_private.pricing_evidence_revoke() from public,anon,authenticated;
create trigger pricing_evidence_invalidate after insert or update or delete on public.pricing_private_reviews
 for each row execute function health_private.pricing_evidence_revoke();
