-- Feature 08 read-only security checks. No fake clinics or prices are inserted.
-- Run with psql -v ON_ERROR_STOP=1 -f tests/pricing-readonly.sql
begin;
do $$
begin
 if has_table_privilege('anon','public.pricing_entries','select') then
  raise exception 'Anonymous private pricing exposure';
 end if;
 if has_table_privilege('anon','public.pricing_audit','select') then
  raise exception 'Anonymous audit exposure';
 end if;
 if has_table_privilege('anon','public.pricing_private_reviews','select') then
  raise exception 'Anonymous private evidence exposure';
 end if;
 if has_column_privilege('authenticated','public.pricing_entries','private_notes','select')
   or has_column_privilege('authenticated','public.pricing_entries','evidence_path','select')
   or has_column_privilege('authenticated','public.pricing_entries','reviewed_by','select') then
  raise exception 'Sensitive pricing columns exposed to staff';
 end if;
 if not has_table_privilege('anon','public.public_treatment_pricing','select') then
  raise exception 'Verified pricing view is inaccessible';
 end if;
 if not exists(select 1 from pg_class where oid='public.pricing_entries'::regclass and relrowsecurity) then
  raise exception 'Pricing row security missing';
 end if;
 if not exists(select 1 from pg_class where oid='public.pricing_public'::regclass and relrowsecurity) then
  raise exception 'Public pricing model RLS missing';
 end if;
 if not exists(select 1 from pg_class where oid='public.pricing_private_reviews'::regclass and relrowsecurity) then
  raise exception 'Private review RLS missing';
 end if;
 if not exists(select 1 from pg_class where oid='public.pricing_reports'::regclass and relrowsecurity) then
  raise exception 'Price reports RLS missing';
 end if;
 if not exists(select 1 from pg_class where oid='public.public_treatment_pricing'::regclass
  and reloptions @> array['security_invoker=true']) then
  raise exception 'Public pricing must be invoker security';
 end if;
 if exists(select 1 from information_schema.columns where table_schema='public'
  and table_name='public_treatment_pricing'
  and column_name in ('private_notes','evidence_path','reviewed_by','reporter')) then
  raise exception 'Sensitive price data appears in public view';
 end if;
 if not exists(select 1 from pg_constraint where conname='pricing_amounts_valid') then
  raise exception 'Price validation constraint missing';
 end if;
 if not exists(select 1 from pg_constraint where conname='pricing_rescue_valid') then
  raise exception 'Rescuer price validation constraint missing';
 end if;
end $$;
set local role anon;
select count(*) as reviewed_public_service_prices from public.public_treatment_pricing;
rollback;
