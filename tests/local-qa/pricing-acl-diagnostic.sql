-- Disposable local database diagnostic. No data rows or hosted systems are accessed.
\echo 'PRICING ACL / RLS / TRIGGER / FUNCTION DIAGNOSTIC'
select
 has_table_privilege('authenticated','public.pricing_entries','UPDATE') as authenticated_table_update,
 has_column_privilege('authenticated','public.pricing_entries','reviewed_at','UPDATE') as authenticated_reviewed_at_update,
 has_column_privilege('authenticated','public.pricing_entries','reviewed_by','UPDATE') as authenticated_reviewed_by_update,
 has_column_privilege('authenticated','public.pricing_entries','private_notes','SELECT') as authenticated_private_notes_select,
 has_column_privilege('authenticated','public.pricing_entries','evidence_path','SELECT') as authenticated_evidence_path_select,
 (select relrowsecurity from pg_class where oid='public.pricing_entries'::regclass) as rls_enabled;
select policyname,cmd,roles,qual,with_check
 from pg_policies where schemaname='public' and tablename='pricing_entries' order by policyname;
select tgname,pg_get_triggerdef(oid) from pg_trigger
 where tgrelid='public.pricing_entries'::regclass and not tgisinternal order by tgname;
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
 p.prosecdef,pg_get_functiondef(p.oid)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='public' and p.proname in ('admin_review_pricing_entry','admin_moderate_pricing_report'))
    or (n.nspname='health_private' and p.proname in ('can_schedule','can_operate','is_health_admin'))
 order by n.nspname,p.proname,arguments;
do $$
begin
 if not (select relrowsecurity from pg_class where oid='public.pricing_entries'::regclass) then
  raise exception 'pricing_entries RLS is disabled';
 end if;
 if has_table_privilege('authenticated','public.pricing_entries','UPDATE') then
  raise exception 'Unexpected table-level UPDATE grant remains';
 end if;
 if has_column_privilege('authenticated','public.pricing_entries','reviewed_at','UPDATE') then
  raise exception 'Unexpected reviewed_at UPDATE column grant remains';
 end if;
 if has_column_privilege('authenticated','public.pricing_entries','reviewed_by','UPDATE') then
  raise exception 'Unexpected reviewed_by UPDATE column grant';
 end if;
 if has_column_privilege('authenticated','public.pricing_entries','private_notes','SELECT')
    or has_column_privilege('authenticated','public.pricing_entries','evidence_path','SELECT') then
  raise exception 'Private pricing columns exposed to authenticated role';
 end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='admin_review_pricing_entry' and p.prosecdef) then
  raise exception 'Narrow SECURITY DEFINER pricing review RPC missing';
 end if;
 if to_regprocedure('health_private.can_operate(uuid,text)') is null then
  raise exception 'Existing can_operate(uuid,text) authorization helper missing';
 end if;
end $$;
