-- Feature 09: cancellation should not leave a stale pending reschedule proposal.
-- Preserve protected-field trigger, and continue enforcing customer ownership/staff clinic assignment.
create or replace function public.cancel_own_appointment(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype;
begin
 if auth.uid() is null then return false;end if;
 select * into a from public.appointment_requests where id=p_id and user_id=auth.uid() for update;
 if not found or a.status not in ('requested','confirmed') or a.requested_at<=now() then return false;end if;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status='cancelled',status_note='Cancelled by customer',
  reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null where id=p_id;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,auth.uid(),'reschedule_closed',a.status,'cancelled','Customer cancellation closed the pending proposal');
 end if;
 return true;
end $$;
revoke all on function public.cancel_own_appointment(uuid) from public,anon;
grant execute on function public.cancel_own_appointment(uuid) to authenticated;

create or replace function public.clinic_appointment_action(p_id uuid,p_status text,p_note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; closing boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status not in ('confirmed','cancelled','rejected','completed','no_show') then
   raise exception 'Unsupported clinic status';
 end if;
 if length(btrim(coalesce(p_note,'')))>500 then raise exception 'Reason too long';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_schedule(a.clinic_id) then raise exception 'Clinic authorization required';end if;
 closing := p_status in ('cancelled','rejected');
 if a.reschedule_target_slot_id is not null and not closing then
    raise exception 'Resolve rescheduling before confirming or completing the appointment';
 end if;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule',a.id::text,true);
 end if;
 update public.appointment_requests set status=p_status,status_note=left(btrim(coalesce(p_note,'')),500),
 reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null where id=p_id;
 if a.reschedule_target_slot_id is not null then
  perform set_config('health_private.approved_reschedule','',true);
  insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
  values(a.id,a.clinic_id,auth.uid(),'reschedule_closed',a.status,p_status,'Clinic decision closed the pending proposal');
 end if;
 return true;
end $$;
revoke all on function public.clinic_appointment_action(uuid,text,text) from public,anon;
grant execute on function public.clinic_appointment_action(uuid,text,text) to authenticated;
