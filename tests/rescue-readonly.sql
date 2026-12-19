-- Feature 07 read-only production-safe rescue security checks.
-- Run using psql -v ON_ERROR_STOP=1 -f tests/rescue-readonly.sql
begin;
do $$
begin
  if has_table_privilege('anon','public.rescue_support','select') then
    raise exception 'Anonymous access to private rescue claims';
  end if;
  if has_table_privilege('anon','public.rescue_support_audit','select') then
    raise exception 'Anonymous access to private rescue audit';
  end if;
  if not has_table_privilege('anon','public.rescue_directory','select') then
    raise exception 'Public rescue directory is not queryable';
  end if;
  if not has_table_privilege('anon','public.public_rescue_support','select') then
    raise exception 'Public reviewed rescue support is inaccessible';
  end if;
  if not exists (select 1 from pg_class where oid='public.rescue_support'::regclass and relrowsecurity) then
    raise exception 'RLS disabled for rescue support';
  end if;
  if not exists (select 1 from pg_class where oid='public.rescue_support_audit'::regclass and relrowsecurity) then
    raise exception 'RLS disabled for rescue audit';
  end if;
  if exists (select 1 from information_schema.columns where table_schema='public'
    and table_name in ('public_rescue_support','rescue_directory')
    and column_name in ('private_notes','evidence_path','reviewed_by')) then
    raise exception 'Private rescue metadata leaked into public views';
  end if;
  if not exists (select 1 from pg_class where oid='public.rescue_public_claims'::regclass and relrowsecurity) then
    raise exception 'Public reviewed claims table must have RLS enabled';
  end if;
  if exists(select 1 from information_schema.columns where table_schema='public' and
    table_name='rescue_public_claims' and column_name in ('private_notes','evidence_path','reviewed_by')) then
    raise exception 'Private fields present in public rescue data';
  end if;
  if not exists (
    select 1 from pg_class where oid='public.public_rescue_support'::regclass and reloptions @> array['security_invoker=true']
  ) then raise exception 'Public rescue support must be security invoker';end if;
  if not exists (
    select 1 from pg_class where oid='public.rescue_directory'::regclass and reloptions @> array['security_invoker=true']
  ) then raise exception 'Rescue directory must be security invoker';end if;
  if not exists (select 1 from pg_constraint where conname='rescue_appointment_species_check') then
    raise exception 'Rescue appointment species constraint missing';
  end if;
end $$;
set local role anon;
select count(*) as published_clinics from public.rescue_directory;
select count(*) as verified_rescue_claims from public.public_rescue_support;
rollback;
