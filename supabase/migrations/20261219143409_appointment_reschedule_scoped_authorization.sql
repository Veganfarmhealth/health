-- Feature 09: scoped trigger permission for customer proposal writes.
-- Requests still require owner verification, a future actual slot in the same clinic,
-- and the original reservation stays locked until independent clinic acceptance.
create or replace function public.request_appointment_reschedule(p_id uuid,p_target_slot_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found or a.user_id<>auth.uid() then return false;end if;
 if a.status not in ('requested','confirmed') or a.requested_at<=now() then raise exception 'Only future active appointments can be rescheduled';end if;
 if a.reschedule_target_slot_id is not null then raise exception 'A reschedule request is already pending';end if;
 if a.slot_id=p_target_slot_id then raise exception 'Select a different appointment time';end if;
 select * into target from public.vetnow_slots where id=p_target_slot_id;
 if not found or target.clinic_id<>a.clinic_id or not target.is_open or target.starts_at<=now() then
   raise exception 'New slot unavailable';end if;
 perform set_config('health_private.approved_reschedule',a.id::text,true);
 update public.appointment_requests set reschedule_target_slot_id=p_target_slot_id,
 reschedule_requested_by=auth.uid(),reschedule_requested_at=now(),updated_at=now() where id=p_id;
 perform set_config('health_private.approved_reschedule','',true);
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status)
 values(a.id,a.clinic_id,auth.uid(),'reschedule_requested',a.status,a.status);
 return true;
end $$;
revoke all on function public.request_appointment_reschedule(uuid,uuid) from public,anon;
grant execute on function public.request_appointment_reschedule(uuid,uuid) to authenticated;
