-- A-27: fail closed when historical staff membership and account enforcement disagree.
-- A suspension decision normally deletes clinic membership; a stale or privileged
-- restoration must not inflate the number of eligible active veterinarians.
-- No user data is exposed and clinic/role authorization remains unchanged.
create or replace function health_private.validate_team_account()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if not exists(select 1 from auth.users u
   where u.id=new.user_id and u.email_confirmed_at is not null)
 then raise exception 'Existing confirmed account required'; end if;
 if exists(select 1 from public.health_account_enforcements e
   where e.user_id=new.user_id
     and e.enforcement_status in ('suspended','permanently_banned'))
 then raise exception 'Restricted account cannot be assigned to clinic'; end if;
 return new;
end $body$;
revoke all on function health_private.validate_team_account() from public,anon,authenticated;
-- Existing INSERT trigger is retained; guard user_id reassignment as well.
create trigger validate_team_account_reassignment
before update of user_id on public.vetnow_staff
for each row execute function health_private.validate_team_account();

-- A-27: replace dashboard function without widening its authorized audience.
-- SECURITY DEFINER is narrowly gated to a live verified clinic, scoped staff
-- operations, and a usable account. No animal names or private health records.
create or replace function public.professional_clinic_dashboard_summary(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result jsonb; open_slots bigint; doctors bigint;
begin
 if p_clinic is null or not health_private.health_account_usable()
    or not health_private.can_operate(p_clinic,'appointment')
    or not exists(select 1 from public.clinics c where c.id=p_clinic
       and c.active is true and c.published is true and c.verification_status='approved') then
  raise exception 'Current verified clinic appointment access required';
 end if;
 select pg_catalog.jsonb_build_object(
   'today', count(*) filter(where (a.requested_at at time zone 'Asia/Kolkata')::date =
                                    (now() at time zone 'Asia/Kolkata')::date),
   'upcoming', count(*) filter(where a.status in ('requested','confirmed') and a.requested_at>=now()),
   'pending', count(*) filter(where a.status='requested'),
   'confirmed', count(*) filter(where a.status='confirmed'),
   'completed', count(*) filter(where a.status='completed'),
   'cancelled', count(*) filter(where a.status='cancelled'),
   'reschedules', count(*) filter(where a.status in ('requested','confirmed')
                                   and a.reschedule_target_slot_id is not null)
 ) into result
 from public.appointment_requests a where a.clinic_id=p_clinic;

 select count(*) into open_slots
 from public.vetnow_slots s where s.clinic_id=p_clinic and s.is_open
   and s.starts_at>now()
   and (select count(*) from public.appointment_requests a
     where a.slot_id=s.id and a.status in ('requested','confirmed'))<s.capacity;
 select count(*) into doctors from public.vetnow_staff s
 where s.clinic_id=p_clinic and s.professional_role='veterinarian'
   and not exists(
     select 1 from public.health_account_enforcements e
     where e.user_id=s.user_id
       and e.enforcement_status in ('suspended','permanently_banned')
   );

 return result||pg_catalog.jsonb_build_object('slots',open_slots,'active_veterinarians',doctors);
end $body$;
revoke all on function public.professional_clinic_dashboard_summary(uuid) from public,anon;
grant execute on function public.professional_clinic_dashboard_summary(uuid) to authenticated;
comment on function public.professional_clinic_dashboard_summary(uuid) is
 'Role-scoped, live-verified clinic appointment counts only. Never includes patient, contact or medical data.';
