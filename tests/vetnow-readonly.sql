-- Safe read-only smoke tests; run with psql -v ON_ERROR_STOP=1.
begin;
do $$ begin
if has_table_privilege('anon','public.vetnow_slots','select') or has_table_privilege('anon','public.appointment_requests','select') or has_table_privilege('anon','public.vetnow_staff_capacity','select') then raise exception 'Private data exposed'; end if;
if not has_table_privilege('anon','public.vetnow_available','select') then raise exception 'Availability inaccessible';end if;
if ('2026-12-19 18:30:00+00'::timestamptz at time zone 'Asia/Kolkata')::date<>date '2026-12-20' then raise exception 'IST boundary failed';end if;
if not exists(select 1 from pg_constraint where conname='vetnow_no_overlap') then raise exception 'Overlap constraint missing';end if;
end $$;
set local role anon;
select count(*) from public.vetnow_available;
select count(*) from public.vetnow_directory;
rollback;