-- Clinical A Feature 10: server-computed clinic dashboard statistics.
-- SECURITY DEFINER is narrowly gated to a live verified clinic, scoped staff
-- operations, and a usable account. No animal names or private health records.
create function public.professional_clinic_dashboard_summary(p_clinic uuid)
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
 where s.clinic_id=p_clinic and s.professional_role='veterinarian';

 return result||pg_catalog.jsonb_build_object('slots',open_slots,'active_veterinarians',doctors);
end $body$;
revoke all on function public.professional_clinic_dashboard_summary(uuid) from public,anon;
grant execute on function public.professional_clinic_dashboard_summary(uuid) to authenticated;
comment on function public.professional_clinic_dashboard_summary(uuid) is
 'Role-scoped, live-verified clinic appointment counts only. Never includes patient, contact or medical data.';
