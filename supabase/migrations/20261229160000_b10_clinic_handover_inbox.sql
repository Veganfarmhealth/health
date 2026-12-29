-- B-10: authenticated receiving-clinic handover inbox.
-- Only active operational clinic staff can list proposals for their clinic.
-- Proposals do not represent dispatch, transfer completion or acceptance.
create function public.vfh_my_clinic_rescue_handovers(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;
begin
 if p_clinic is null or not health_private.health_account_usable()
   or not health_private.can_operate(p_clinic,'appointment')
   or not exists(select 1 from public.clinics c where c.id=p_clinic
    and c.active and c.published and c.verification_status='approved') then
  raise exception 'Currently verified receiving clinic access required';
 end if;
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'emergency_id',h.emergency_id,'clinic_id',h.clinic_id,
   'status',h.status,'reason',h.reason,'created_at',h.created_at,
   'responded_at',h.responded_at
  ) order by h.created_at desc),'[]'::jsonb)
 into rows
 from (select h.* from public.vfh_rescue_clinic_handovers h
  where h.clinic_id=p_clinic order by h.created_at desc limit 100)h;
 return rows;
end $body$;
revoke all on function public.vfh_my_clinic_rescue_handovers(uuid) from public,anon;
grant execute on function public.vfh_my_clinic_rescue_handovers(uuid) to authenticated;
comment on function public.vfh_my_clinic_rescue_handovers(uuid) is
 'Authenticated current receiving clinic handover status, not a dispatch or medical triage confirmation.';
