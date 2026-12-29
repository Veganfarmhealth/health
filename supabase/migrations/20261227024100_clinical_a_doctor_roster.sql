-- Clinical A: staff-scoped list of currently assigned doctors for scheduling.
-- Names appear only if a separately reviewed approved onboarding record exists.
create function public.clinical_doctor_roster(p_clinic uuid)
returns table(doctor_id uuid,doctor_label text)
language sql stable security definer set search_path='' as $body$
 select s.user_id,
  coalesce((select a.professional_name
   from public.professional_onboarding_applications a
   where a.applicant_id=s.user_id and a.requested_role='veterinarian'
    and a.status='approved' and a.reviewed_by is distinct from a.applicant_id
   order by a.reviewed_at desc limit 1),
   'Veterinarian '||left(s.user_id::text,8)) as doctor_label
 from public.vetnow_staff s
 where s.clinic_id=p_clinic and s.professional_role='veterinarian'
  and health_private.health_account_usable()
  and health_private.can_operate(p_clinic,'schedule')
  and exists(select 1 from public.clinics c where c.id=p_clinic
    and c.active and c.published and c.verification_status='approved')
 order by doctor_label,s.user_id
 limit 100;
$body$;
revoke all on function public.clinical_doctor_roster(uuid) from public,anon;
grant execute on function public.clinical_doctor_roster(uuid) to authenticated;
comment on function public.clinical_doctor_roster(uuid) is
 'Staff-only doctor roster for authenticated clinic scheduling; only reviewed professional names, no private registration fields.';
