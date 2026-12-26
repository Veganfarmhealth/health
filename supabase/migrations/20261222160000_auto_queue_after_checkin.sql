-- Feature 16: atomic, idempotent queue registration after an authorized
-- reception check-in. Applies equally to manual and secure QR check-in RPCs.
-- New arrivals only; historic check-ins are not silently backfilled.
-- No public access or patient data is added to queue visibility.
create function health_private.vfh_auto_queue_after_checkin()
returns trigger
language plpgsql security definer set search_path='' as $$
declare registered jsonb;
begin
 if auth.uid() is null or not health_private.can_operate(new.clinic_id,'appointment') then
  raise exception 'Authorized clinic reception required for automatic queue registration';
 end if;
 registered:=public.register_clinic_queue(new.clinic_id,new.appointment_id,null);
 if registered is null or registered->>'queue_id' is null then
  raise exception 'Unable to register clinic queue atomically';
 end if;
 return new;
end $$;
revoke all on function health_private.vfh_auto_queue_after_checkin()
 from public,anon,authenticated;
create trigger vfh_auto_queue_after_checkin
after insert on public.reception_checkins
for each row execute function health_private.vfh_auto_queue_after_checkin();
comment on function health_private.vfh_auto_queue_after_checkin() is
 'Atomic queue registration for authorized manual and QR check-ins. Rejected queue writes roll back check-in. Existing entries remain idempotent; no historical backfill.';
