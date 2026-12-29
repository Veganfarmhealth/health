-- A11 private owner follow-up and grievance foundation. No booking eligibility changes.
create table health_private.a11_grievances (
 id uuid primary key default extensions.gen_random_uuid(),
 appointment_id uuid not null references public.appointment_requests(id),
 owner_id uuid not null references auth.users(id),
 description text not null check(length(btrim(description)) between 20 and 2000),
 created_at timestamptz not null default now(),
 unique(appointment_id,owner_id)
);
alter table health_private.a11_grievances enable row level security;
revoke all on health_private.a11_grievances from public,anon,authenticated;
create function public.a11_submit_grievance(p_appointment uuid,p_description text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if auth.uid() is null or not health_private.health_account_usable() then raise exception 'Active account required';end if;
 if not exists(select 1 from public.appointment_requests a where a.id=p_appointment and a.user_id=auth.uid()) then raise exception 'Appointment unavailable';end if;
 insert into health_private.a11_grievances(appointment_id,owner_id,description)
 values(p_appointment,auth.uid(),btrim(p_description)) returning id into v_id;
 return v_id;
end $$;
create function public.a11_my_care_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not health_private.health_account_usable() then raise exception 'Active account required';end if;
 return jsonb_build_object('trust_score',60,'classification','neutral','score_policy','initial_only_no_deductions',
 'followups',coalesce((select jsonb_agg(to_jsonb(f)) from (
 select t.id,t.animal_id,a.name,t.follow_up_at,t.outcome,
 case when t.follow_up_at<=now() then 'due' else 'scheduled' end as reminder_state,
 (select max(u.created_at) from public.animal_recovery_updates u where u.animal_id=t.animal_id) as latest_observation
 from public.vfh_treatment_completions t join public.customer_animals a on a.id=t.animal_id
 where a.user_id=auth.uid() and t.follow_up_at is not null
 order by t.follow_up_at desc limit 100) f),'[]'::jsonb),
 'grievances',coalesce((select jsonb_agg(to_jsonb(g)) from (
 select id,appointment_id,created_at from health_private.a11_grievances where owner_id=auth.uid() order by created_at desc limit 100) g),'[]'::jsonb));
end $$;
revoke all on function public.a11_submit_grievance(uuid,text),public.a11_my_care_overview() from public,anon;
grant execute on function public.a11_submit_grievance(uuid,text),public.a11_my_care_overview() to authenticated;
