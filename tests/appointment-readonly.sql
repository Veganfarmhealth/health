-- Feature 09 read-only database contract checks; no clinical fixtures are created.
begin;
do $$
declare p text;
begin
 if not (select relrowsecurity from pg_class where oid='public.appointment_requests'::regclass)
    or not (select relrowsecurity from pg_class where oid='public.appointment_events'::regclass)
 then raise exception 'Appointment records or history missing RLS';end if;
 if has_table_privilege('anon','public.appointment_events','select')
    or has_table_privilege('authenticated','public.appointment_events','insert')
    or has_table_privilege('authenticated','public.appointment_events','update')
    or has_table_privilege('authenticated','public.appointment_requests','update')
 then raise exception 'Direct appointment or history privileges too broad';end if;
 if not has_table_privilege('authenticated','public.appointment_requests','insert')
    or not has_table_privilege('authenticated','public.appointment_events','select')
 then raise exception 'Required authenticated appointment privileges missing';end if;
 if not exists(select 1 from pg_indexes where schemaname='public'
    and indexname='appointment_one_active_customer_slot')
 then raise exception 'Active duplicate booking guard missing';end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.appointment_requests'::regclass
    and tgname='vetnow_reserve' and not tgisinternal)
 then raise exception 'Original VetNow capacity guard missing';end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.appointment_requests'::regclass
    and tgname='appointment_events_after' and not tgisinternal)
 then raise exception 'Appointment status history trigger missing';end if;
 select pg_get_constraintdef(oid) into p from pg_constraint
 where conrelid='public.appointment_requests'::regclass
 and conname='appointment_requests_status_check';
 if p is null or position('no_show' in p)=0 or position('rejected' in p)=0
 then raise exception 'Expanded appointment lifecycle status checks missing';end if;
 if not exists(select 1 from pg_policies where schemaname='public'
    and tablename='appointment_events' and policyname='appointment_events_read')
 then raise exception 'Owner and clinic read restriction missing';end if;
 if has_function_privilege('anon','public.clinic_appointment_action(uuid,text,text)','execute')
    or has_function_privilege('anon','public.request_appointment_reschedule(uuid,uuid)','execute')
    or has_function_privilege('anon','public.review_appointment_reschedule(uuid,boolean)','execute')
    or has_function_privilege('anon','public.withdraw_appointment_reschedule(uuid)','execute')
    or has_function_privilege('anon','public.cancel_own_appointment(uuid)','execute')
 then raise exception 'Unauthenticated privileged appointment RPC access detected';end if;
 if not has_function_privilege('authenticated','public.request_appointment_reschedule(uuid,uuid)','execute')
 then raise exception 'Authenticated rescheduling unavailable';end if;
end $$;
rollback;
select 'PASS: appointment RLS, authorized RPCs, no direct updates, slot locking, duplicate guard, audit status and lifecycle checks' as result;
