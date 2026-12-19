-- Feature 10 Stage 1B: permission scopes for existing clinic team assignments.
-- Admin and legacy staff behavior retained; no service-role client use.
create or replace function health_private.can_operate(p_clinic uuid,p_scope text)
returns boolean language sql stable security invoker set search_path='' as $scope$
 select auth.uid() is not null and p_clinic is not null
 and p_scope in ('appointment','clinical','schedule','pricing')
 and (health_private.is_health_admin() or exists(
 select 1 from public.vetnow_staff s where s.clinic_id=p_clinic and s.user_id=auth.uid()
 and (s.professional_role in ('legacy_staff','clinic_owner','clinic_administrator')
 or (s.professional_role='veterinarian' and p_scope in ('appointment','clinical','schedule'))
 or (s.professional_role='receptionist' and p_scope in ('appointment','schedule')))));
$scope$;
revoke all on function health_private.can_operate(uuid,text) from public,anon;
grant execute on function health_private.can_operate(uuid,text) to authenticated;

drop policy pricing_staff_select on public.pricing_entries;
create policy pricing_staff_select on public.pricing_entries for select to authenticated
 using(health_private.can_operate(clinic_id,'pricing'));
drop policy pricing_staff_insert on public.pricing_entries;
create policy pricing_staff_insert on public.pricing_entries for insert to authenticated
 with check(health_private.can_operate(clinic_id,'pricing'));
drop policy pricing_staff_update on public.pricing_entries;
create policy pricing_staff_update on public.pricing_entries for update to authenticated
 using(health_private.can_operate(clinic_id,'pricing'))
 with check(health_private.can_operate(clinic_id,'pricing'));

drop policy slots_staff_insert on public.vetnow_slots;
create policy slots_staff_insert on public.vetnow_slots for insert to authenticated
 with check(health_private.can_operate(clinic_id,'schedule') and starts_at>now());
drop policy slots_staff_update on public.vetnow_slots;
create policy slots_staff_update on public.vetnow_slots for update to authenticated
 using(health_private.can_operate(clinic_id,'schedule'))
 with check(health_private.can_operate(clinic_id,'schedule'));

-- Preserve existing SQL RPC logic, capacity and reschedule locks; change only authorization predicates.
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
CREATE OR REPLACE FUNCTION public.review_appointment_reschedule(p_id uuid, p_approve boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype; n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_operate(a.clinic_id,'appointment') then raise exception 'Clinic appointment permission required';end if;
 if a.reschedule_target_slot_id is null then raise exception 'No reschedule pending';end if;
 if a.status not in ('requested','confirmed') then raise exception 'Appointment is no longer active';end if;
 if p_approve then
  select * into target from public.vetnow_slots where id=a.reschedule_target_slot_id for update;
  if not found or not target.is_open or target.starts_at<=now() or target.clinic_id<>a.clinic_id
     or not exists(select 1 from public.public_clinics c where c.id=a.clinic_id) then
    raise exception 'Target slot unavailable';end if;
  select count(*) into n from public.appointment_requests
   where slot_id=target.id and status in ('requested','confirmed');
  if n>=target.capacity then raise exception 'Target slot full';end if;
  -- A separately permissioned RPC writes the protected slot, not direct API updates.
  -- The protected-field trigger allows this only under a transaction-local reviewed flag.
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set slot_id=target.id,requested_at=target.starts_at,
   reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null,updated_at=now()
   where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 else
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set reschedule_target_slot_id=null,reschedule_requested_by=null,
   reschedule_requested_at=null,updated_at=now() where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 end if;
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
 values(a.id,a.clinic_id,auth.uid(),case when p_approve then 'reschedule_accepted' else 'reschedule_declined' end,
 a.status,a.status,case when p_approve then 'Slot changed after clinic review' else 'Original slot retained' end);
 return true;
end $function$;
comment on function health_private.can_operate(uuid,text) is 'Per-clinic operation authorization. Legacy staff privileges retained; receptionist cannot complete visits or manage pricing.';