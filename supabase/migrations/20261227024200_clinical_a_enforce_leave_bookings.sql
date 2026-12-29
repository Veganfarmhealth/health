-- Clinical A: keep doctor leave enforced even if another staff actor
-- attempts to reopen an assigned slot or routes an appointment into it.
-- Booking gate is lexically after vetnow_reserve, which locks the slot first.
create function health_private.enforce_clinical_doctor_leave_on_slot()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if new.is_open is true and exists(
  select 1 from public.clinical_slot_doctors d
   join public.clinical_doctor_leave l on l.clinic_id=d.clinic_id
     and l.doctor_user_id=d.doctor_user_id
  where d.slot_id=new.id and d.clinic_id=new.clinic_id
   and l.cancelled_at is null
   and l.starts_at<new.ends_at and l.ends_at>new.starts_at
 ) then
  raise exception 'Assigned doctor is on leave; slot must remain closed';
 end if;
 return new;
end $body$;
revoke all on function health_private.enforce_clinical_doctor_leave_on_slot()
 from public,anon,authenticated;
create trigger clinical_a_doctor_leave_slot_gate
before insert or update of is_open,starts_at,ends_at on public.vetnow_slots
for each row execute function health_private.enforce_clinical_doctor_leave_on_slot();

create function health_private.enforce_clinical_doctor_leave_on_booking()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if new.slot_id is not null and new.status in ('requested','confirmed')
    and exists(
     select 1 from public.clinical_slot_doctors d
     join public.vetnow_slots s on s.id=d.slot_id
     join public.clinical_doctor_leave l on l.clinic_id=d.clinic_id
       and l.doctor_user_id=d.doctor_user_id
     where d.slot_id=new.slot_id and d.clinic_id=new.clinic_id
       and l.cancelled_at is null
       and l.starts_at<s.ends_at and l.ends_at>s.starts_at
    ) then
  raise exception 'Doctor unavailable: appointment booking cannot proceed';
 end if;
 return new;
end $body$;
revoke all on function health_private.enforce_clinical_doctor_leave_on_booking()
 from public,anon,authenticated;
-- The prefix zz orders this after the existing vetnow_reserve lock on INSERT.
create trigger zz_clinical_a_doctor_leave_booking_gate
before insert or update of slot_id,status on public.appointment_requests
for each row execute function health_private.enforce_clinical_doctor_leave_on_booking();

comment on function health_private.enforce_clinical_doctor_leave_on_booking() is
 'Transaction-synchronized doctor leave booking guard; preserves all existing patient data.';
