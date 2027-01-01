-- B-45 catalog-backed security inventory. Run only after the full historical chain
-- has been replayed into disposable local Supabase. This is read-only catalog SQL.
with function_rows as (
 select p.oid,n.nspname as schema_name,p.proname,
        pg_get_function_identity_arguments(p.oid) as identity_arguments,
        pg_get_userbyid(p.proowner) as owner_name,
        coalesce(r.rolsuper,false) as owner_is_superuser,
        coalesce(r.rolbypassrls,false) as owner_bypasses_rls,
        l.lanname as language,p.prosecdef as security_definer,
        p.prokind,p.provolatile,p.proconfig,p.prosrc,
        coalesce(p.proacl,acldefault('f',p.proowner)) as acl
 from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace
 join pg_language l on l.oid=p.prolang
 left join pg_roles r on r.rolname=pg_get_userbyid(p.proowner)
 where n.nspname in ('public','health_private','storage')
   and p.prokind in ('f','p')
), function_inventory as (
 select f.oid,f.schema_name,f.proname,f.identity_arguments,f.owner_name,
        f.owner_is_superuser,f.owner_bypasses_rls,f.language,f.security_definer,
        f.prokind,f.provolatile,
        coalesce((select x from unnest(coalesce(f.proconfig,'{}'::text[])) x
                  where x like 'search_path=%' limit 1),'(database default)') as search_path,
        coalesce((select bool_or(a.grantee=0 and a.privilege_type='EXECUTE')
                  from aclexplode(f.acl) a),false) as explicit_public_execute,
        coalesce((select jsonb_agg(jsonb_build_object(
           'grantee',case when a.grantee=0 then 'PUBLIC' else coalesce(gr.rolname,a.grantee::text) end,
           'grantable',a.is_grantable) order by a.grantee)
         from aclexplode(f.acl) a left join pg_roles gr on gr.oid=a.grantee
         where a.privilege_type='EXECUTE'),'[]'::jsonb) as explicit_execute_grantees,
        has_function_privilege('anon',f.oid,'EXECUTE') as anon_can_execute,
        has_function_privilege('authenticated',f.oid,'EXECUTE') as authenticated_can_execute,
        has_function_privilege('service_role',f.oid,'EXECUTE') as service_role_can_execute,
        (f.prosrc ~* '(execute|format[[:space:]]*[(])') as dynamic_sql_marker,
        (f.prosrc ~* 'auth[.]uid|auth[.]role|health_account_usable|can_operate|is_health_admin|is_senior_account_enforcer|current_user|session_user') as authorization_marker,
        coalesce((select jsonb_agg(distinct jsonb_build_object('schema',m[2],'relation',m[3]))
         from regexp_matches(f.prosrc,'(?i)(from|join|update|into|delete[[:space:]]+from)[[:space:]]+(public|health_private|storage)[.]([a-z_][a-z0-9_]*)','g') as m),'[]'::jsonb) as source_relation_references,
        coalesce((select jsonb_agg(jsonb_build_object(
           'schema',rn.nspname,'relation',rc.relname,'kind',rc.relkind
         ) order by rn.nspname,rc.relname)
         from pg_depend d
         join pg_class rc on rc.oid=d.refobjid
         join pg_namespace rn on rn.oid=rc.relnamespace
         where d.classid='pg_proc'::regclass and d.objid=f.oid
           and d.refclassid='pg_class'::regclass),'[]'::jsonb) as catalog_relation_dependencies
 from function_rows f
), table_inventory as (
 select n.nspname as schema_name,c.relname as relation_name,
        c.relkind,c.relrowsecurity as rls_enabled,
        c.relforcerowsecurity as force_rls,
        pg_get_userbyid(c.relowner) as owner_name,
        coalesce(to_jsonb(c.reloptions),'[]'::jsonb) as relation_options,
        jsonb_build_object(
          'anon',jsonb_build_object('select',has_table_privilege('anon',c.oid,'SELECT'),'insert',has_table_privilege('anon',c.oid,'INSERT'),'update',has_table_privilege('anon',c.oid,'UPDATE'),'delete',has_table_privilege('anon',c.oid,'DELETE')),
          'authenticated',jsonb_build_object('select',has_table_privilege('authenticated',c.oid,'SELECT'),'insert',has_table_privilege('authenticated',c.oid,'INSERT'),'update',has_table_privilege('authenticated',c.oid,'UPDATE'),'delete',has_table_privilege('authenticated',c.oid,'DELETE')),
          'service_role',jsonb_build_object('select',has_table_privilege('service_role',c.oid,'SELECT'),'insert',has_table_privilege('service_role',c.oid,'INSERT'),'update',has_table_privilege('service_role',c.oid,'UPDATE'),'delete',has_table_privilege('service_role',c.oid,'DELETE'))
        ) as effective_crud_privileges,
        coalesce((select jsonb_agg(jsonb_build_object(
          'grantee',case when a.grantee=0 then 'PUBLIC' else coalesce(gr.rolname,a.grantee::text) end,
          'privilege',a.privilege_type,'grantable',a.is_grantable) order by a.grantee,a.privilege_type)
          from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
          left join pg_roles gr on gr.oid=a.grantee),'[]'::jsonb) as explicit_table_privileges
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','health_private','storage')
   and c.relkind in ('r','p','v','m','f')
), policy_inventory as (
 select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
 from pg_policies
 where schemaname in ('public','health_private','storage')
)
select jsonb_pretty(jsonb_build_object(
 'generated_at',now(),
 'database',current_database(),
 'role_membership',jsonb_build_object(
   'anon_member_of_authenticated',pg_has_role('anon','authenticated','MEMBER'),
   'authenticated_member_of_anon',pg_has_role('authenticated','anon','MEMBER'),
   'service_role_member_of_authenticated',pg_has_role('service_role','authenticated','MEMBER')
 ),
 'functions',(select coalesce(jsonb_agg(to_jsonb(x) order by schema_name,proname,identity_arguments),'[]'::jsonb) from function_inventory x),
 'relations',(select coalesce(jsonb_agg(to_jsonb(x) order by schema_name,relation_name),'[]'::jsonb) from table_inventory x),
 'policies',(select coalesce(jsonb_agg(to_jsonb(x) order by schemaname,tablename,policyname),'[]'::jsonb) from policy_inventory x),
 'summary',jsonb_build_object(
  'function_count',(select count(*) from function_inventory),
  'security_definer_count',(select count(*) from function_inventory where security_definer),
  'definer_public_execute_count',(select count(*) from function_inventory where security_definer and explicit_public_execute),
  'definer_anon_execute_count',(select count(*) from function_inventory where security_definer and anon_can_execute),
  'definer_authenticated_execute_count',(select count(*) from function_inventory where security_definer and authenticated_can_execute),
  'definer_dynamic_sql_marker_count',(select count(*) from function_inventory where security_definer and dynamic_sql_marker),
  'definer_default_search_path_count',(select count(*) from function_inventory where security_definer and search_path='(database default)'),
  'definer_no_authorization_marker_count',(select count(*) from function_inventory where security_definer and not authorization_marker),
  'definer_superuser_owner_count',(select count(*) from function_inventory where security_definer and owner_is_superuser),
  'definer_owner_bypass_rls_count',(select count(*) from function_inventory where security_definer and owner_bypasses_rls),
  'definer_unchecked_user_callable_count',(select count(*) from function_inventory where security_definer and (anon_can_execute or authenticated_can_execute) and not authorization_marker and proname not in ('public_available_slot_rows','public_capability_rows')),
  'relation_count',(select count(*) from table_inventory),
  'table_count',(select count(*) from table_inventory where relkind in ('r','p')),
  'rls_enabled_table_count',(select count(*) from table_inventory where relkind in ('r','p') and rls_enabled),
  'view_count',(select count(*) from table_inventory where relkind='v'),
  'security_invoker_view_count',(select count(*) from table_inventory where relkind='v' and relation_options ? 'security_invoker=true'),
  'rls_enabled_relation_count',(select count(*) from table_inventory where rls_enabled),
  'policy_count',(select count(*) from policy_inventory),
  'permissive_policy_count',(select count(*) from policy_inventory where permissive='PERMISSIVE'),
  'restrictive_policy_count',(select count(*) from policy_inventory where permissive='RESTRICTIVE')
 )
));
