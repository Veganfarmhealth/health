-- Phase 7 corrective migration. The recovery read policy must avoid recursion through
-- a SECURITY DEFINER helper called from within its own policy, and grant access only
-- to a currently assigned veterinarian with explicit current-owner consent.
-- No new write/delete privilege is granted to any authenticated role.
create or replace function public.vfh_vet_can_read_recovery(p_animal uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
 select (select auth.uid()) is not null and exists (
   select 1
   from public.animal_clinical_consents g
   join public.customer_animals a on a.id=g.animal_id
   join public.clinics c on c.id=g.clinic_id
   join public.vetnow_staff s on s.clinic_id=g.clinic_id
   where g.animal_id=p_animal
   and g.owner_id=a.user_id
   and g.revoked_at is null and g.expires_at>now()
   and c.active and c.published and c.verification_status='approved'
   and s.user_id=(select auth.uid()) and s.professional_role='veterinarian'
 );
$$;
revoke all on function public.vfh_vet_can_read_recovery(uuid) from public,anon;
grant execute on function public.vfh_vet_can_read_recovery(uuid) to authenticated;
drop policy if exists recovery_vet_read on public.animal_recovery_updates;
create policy recovery_vet_read on public.animal_recovery_updates
for select to authenticated
using(public.vfh_vet_can_read_recovery(animal_id));
