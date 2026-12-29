-- Feature 18: preserve clinic authorization, deny terminal appointment resurrection.
CREATE OR REPLACE FUNCTION public.clinic_appointment_action(p_id uuid, p_status text, p_note text DEFAULT ''::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.appointment_requests%rowtype; closing boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if p_status not in ('confirmed','cancelled','rejected','completed','no_show') then
   raise exception 'Unsupported clinic status';
 end if;
 if length(btrim(coalesce(p_note,'')))>500 then raise exception 'Reason too long';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_operate(a.clinic_id,'appointment') then raise exception 'Clinic appointment permission required';end if;
 -- Terminal states must never be resurrected by privileged clinic staff.
 if a.status not in ('requested','confirmed') then return false;end if;
 if p_status=a.status then return false;end if;
 if p_status in ('completed','no_show') and a.status<>'confirmed' then
   raise exception 'Only confirmed appointments may be clinically closed';
 end if;
 if p_status in ('completed','no_show') and not health_private.can_operate(a.clinic_id,'clinical') then raise exception 'Clinical completion permission required';end if;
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
end $function$;
revoke all on function public.clinic_appointment_action(uuid,text,text) from public,anon;
grant execute on function public.clinic_appointment_action(uuid,text,text) to authenticated;
