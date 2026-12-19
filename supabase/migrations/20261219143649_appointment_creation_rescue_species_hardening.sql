-- Feature 09 intake hardening: prevent client-supplied staff notes or fake pending reschedules.
-- Preserve original VetNow row-lock/capacity protection and published-clinic requirement.
create or replace function health_private.reserve_slot() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.vetnow_slots%rowtype; n integer;
begin
 if new.slot_id is null then raise exception 'Select an actual appointment slot';end if;
 if auth.uid() is null or new.user_id<>auth.uid() or new.status<>'requested' then
   raise exception 'Invalid booking';end if;
 if new.reschedule_target_slot_id is not null or new.reschedule_requested_by is not null
    or new.reschedule_requested_at is not null then
   raise exception 'Rescheduling is not allowed during appointment creation';
 end if;
 if coalesce(new.status_note,'')<>'' then
   raise exception 'Clinic status notes cannot be submitted by customers';
 end if;
 select * into s from public.vetnow_slots where id=new.slot_id for update;
 if not found or not s.is_open or s.starts_at<=now() or s.clinic_id<>new.clinic_id
   or not exists(select 1 from public.public_clinics c where c.id=s.clinic_id) then
   raise exception 'Slot unavailable';end if;
 select count(*) into n from public.appointment_requests
 where slot_id=s.id and status in ('requested','confirmed');
 if n>=s.capacity then raise exception 'Slot full';end if;
 new.requested_at:=s.starts_at;
 new.updated_at:=now();
 return new;
end $$;
revoke all on function health_private.reserve_slot() from public,anon,authenticated;

-- NULL in a rescue species must fail the constraint, not pass via SQL UNKNOWN.
alter table public.appointment_requests drop constraint rescue_appointment_species_check;
alter table public.appointment_requests add constraint rescue_appointment_species_check check(
 (rescue_case=false and rescue_species is null)
 or (rescue_case=true and rescue_species is not null
  and rescue_species in ('Dog','Cat','Cow','Buffalo','Goat','Bird','Horse','Other'))
);
