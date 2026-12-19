-- Feature 10 Stage 1B: non-mutating authorization structure regression.
-- Run on the live DB without inserting any fixtures.
do $verify$
begin
 if not exists (
 select 1 from information_schema.columns
 where table_schema='public' and table_name='vetnow_staff'
 and column_name='professional_role' and column_default like '%legacy_staff%'
 ) then raise exception 'Missing backward-compatible professional role';end if;
 if has_function_privilege('anon','health_private.can_operate(uuid,text)','EXECUTE')
 then raise exception 'Anonymous can execute clinic scope check';end if;
 if not exists (
 select 1 from pg_policies where schemaname='public' and tablename='vetnow_staff'
 and policyname='staff_role_admin_update' and qual like '%is_health_admin%'
 ) then raise exception 'Missing role admin update RLS';end if;
 if not exists (
 select 1 from pg_policies where schemaname='public' and tablename='pricing_entries'
 and policyname='pricing_staff_update' and qual like '%can_operate%'
 ) then raise exception 'Missing scoped pricing policy';end if;
 if not exists (
 select 1 from pg_policies where schemaname='public' and tablename='vetnow_slots'
 and policyname='slots_staff_update' and qual like '%can_operate%'
 ) then raise exception 'Missing scoped scheduling policy';end if;
 if position('Clinical completion permission required' in pg_get_functiondef('public.clinic_appointment_action(uuid,text,text)'::regprocedure))=0
 then raise exception 'Missing restricted clinical completion gate';end if;
 if position('can_operate' in pg_get_functiondef('public.review_appointment_reschedule(uuid,boolean)'::regprocedure))=0
 then raise exception 'Reschedule RPC lacks scoped authorization';end if;
end $verify$;
select 'PASS: Feature 10 role structure, admin RLS, scoped pricing/scheduling, appointment and reschedule authorization' as result;
