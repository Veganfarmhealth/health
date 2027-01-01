-- A-32: serialize reservations with doctor allocation and approved leave.
create or replace function health_private.clinical_slot_booking_eligible(p_slot uuid,p_clinic uuid,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable security definer set search_path='' as $body$
 select not exists(select 1 from public.clinical_slot_doctors d where d.slot_id=p_slot and (
  d.clinic_id<>p_clinic
  or not exists(select 1 from public.vetnow_staff s where s.clinic_id=d.clinic_id and s.user_id=d.doctor_user_id and s.professional_role='veterinarian')
  or exists(select 1 from public.health_account_enforcements e where e.user_id=d.doctor_user_id and e.enforcement_status in ('suspended','permanently_banned'))
  or exists(select 1 from public.clinical_doctor_leave l where l.clinic_id=d.clinic_id and l.doctor_user_id=d.doctor_user_id and l.cancelled_at is null and l.starts_at<p_end and l.ends_at>p_start)
 ));
$body$;
revoke all on function health_private.clinical_slot_booking_eligible(uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated;

-- Lock order matches assignment/leave RPCs: clinic advisory lock, then slot row.
create or replace function health_private.reserve_slot()
returns trigger language plpgsql security definer set search_path='' as $body$
declare s public.vetnow_slots%rowtype; n integer;
begin
 if new.slot_id is null then raise exception 'Select an actual appointment slot';end if;
 if auth.uid() is null or new.user_id<>auth.uid() or new.status<>'requested' then raise exception 'Invalid booking';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.clinic_id::text,41074));
 select * into s from public.vetnow_slots where id=new.slot_id for update;
 if not found or not s.is_open or s.starts_at<=now() or s.clinic_id<>new.clinic_id
    or not exists(select 1 from public.public_clinics c where c.id=s.clinic_id) then raise exception 'Slot unavailable';end if;
 if not health_private.clinical_slot_booking_eligible(s.id,s.clinic_id,s.starts_at,s.ends_at) then
  raise exception 'Assigned doctor is unavailable, restricted, or on approved leave';end if;
 select count(*) into n from public.appointment_requests where slot_id=s.id and status in ('requested','confirmed');
 if n>=s.capacity then raise exception 'Slot full';end if;
 new.requested_at:=s.starts_at;return new;
end $body$;
revoke all on function health_private.reserve_slot() from public,anon,authenticated;

-- Recheck current doctor eligibility under the same clinic lock during reschedule approval.
create or replace function public.review_appointment_reschedule(p_id uuid,p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.appointment_requests%rowtype; target public.vetnow_slots%rowtype; n integer;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into a from public.appointment_requests where id=p_id for update;
 if not found then return false;end if;
 if not health_private.can_operate(a.clinic_id,'appointment') and not health_private.is_health_admin() then
  raise exception 'Clinic appointment permission required';end if;
 if a.reschedule_target_slot_id is null then raise exception 'No reschedule pending';end if;
 if a.status not in ('requested','confirmed') then raise exception 'Appointment is no longer active';end if;
 if p_approve then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.clinic_id::text,41074));
  select * into target from public.vetnow_slots where id=a.reschedule_target_slot_id for update;
  if not found or not target.is_open or target.starts_at<=now() or target.clinic_id<>a.clinic_id
     or not exists(select 1 from public.public_clinics c where c.id=a.clinic_id) then raise exception 'Target slot unavailable';end if;
  if not health_private.clinical_slot_booking_eligible(target.id,target.clinic_id,target.starts_at,target.ends_at) then
   raise exception 'Target doctor is unavailable, restricted, or on approved leave';end if;
  select count(*) into n from public.appointment_requests where slot_id=target.id and status in ('requested','confirmed');
  if n>=target.capacity then raise exception 'Target slot full';end if;
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set slot_id=target.id,requested_at=target.starts_at,
   reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null,updated_at=now() where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 else
  perform set_config('health_private.approved_reschedule',a.id::text,true);
  update public.appointment_requests set reschedule_target_slot_id=null,reschedule_requested_by=null,reschedule_requested_at=null,updated_at=now() where id=a.id;
  perform set_config('health_private.approved_reschedule','',true);
 end if;
 insert into public.appointment_events(appointment_id,clinic_id,actor,event_kind,old_status,new_status,details)
 values(a.id,a.clinic_id,auth.uid(),case when p_approve then 'reschedule_accepted' else 'reschedule_declined' end,
  a.status,a.status,case when p_approve then 'Slot changed after clinic review' else 'Original slot retained' end);
 return true;
end $body$;
revoke all on function public.review_appointment_reschedule(uuid,boolean) from public,anon;
grant execute on function public.review_appointment_reschedule(uuid,boolean) to authenticated;
