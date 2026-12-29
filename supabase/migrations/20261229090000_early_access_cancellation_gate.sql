-- Early Access A: prevent stale/terminated accounts and checked-in patients from
-- cancelling an active clinic encounter. Retain the prior reschedule cleanup and audit.
-- This does NOT create a time-based automatic cancellation policy.
create or replace function public.cancel_own_appointment(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype;
begin
 if not health_private.health_account_usable() then return false;end if;
 select * into a from public.appointment_requests
  where id=p_id and user_id=(select auth.uid()) for update;
 if not found or a.status not in ('requested','confirmed') or a.requested_at<=now() then
  return false;
 end if;
 -- Serialize on appointment first, matching reception's check-in lock order.
 -- A checked-in patient must be handled by an authorized clinic workflow,
 -- not silently cancelled by a pre-arrival customer action.
 if exists(select 1 from public.reception_checkins c where c.appointment_id=a.id)
  or exists(select 1 from public.clinic_queue_entries q where q.appointment_id=a.id) then
  return false;
 end if;
 if a.reschedule_target_slot_id is not null then
  perform pg_catalog.set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status='cancelled',
   status_note='Cancelled by customer',
   reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null
 where id=a.id;
 if a.reschedule_target_slot_id is not null then
  perform pg_catalog.set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events
    (appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,(select auth.uid()),'reschedule_closed',a.status,
    'cancelled','Customer cancellation closed the pending proposal');
 end if;
 return true;
end $body$;
revoke all on function public.cancel_own_appointment(uuid) from public,anon;
grant execute on function public.cancel_own_appointment(uuid) to authenticated;
