create or replace function health_private.public_available_slot_rows()
returns table(id uuid,clinic_id uuid,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select s.id,s.clinic_id,s.starts_at,s.ends_at,s.updated_at
 from public.vetnow_slots s join public.public_clinics c on c.id=s.clinic_id
 where s.is_open and s.starts_at>now()
 and (select count(*) from public.appointment_requests a where a.slot_id=s.id and a.status in ('requested','confirmed'))<s.capacity
$$;
revoke all on function health_private.public_available_slot_rows() from public,anon,authenticated;
grant execute on function health_private.public_available_slot_rows() to anon,authenticated;
create or replace view public.vetnow_available with (security_barrier=true,security_invoker=true) as
select id,clinic_id,starts_at,ends_at,updated_at from health_private.public_available_slot_rows();
create or replace function health_private.public_capability_rows()
returns table(clinic_id uuid,capability text,status text)
language sql stable security definer set search_path=''
as $$
 select a.clinic_id,a.capability,case when a.claim='declared' and a.reviewed_at is not null and a.reviewed_by is not null then 'verified'::text else a.claim end
 from public.clinic_capabilities a join public.public_clinics c on c.id=a.clinic_id
$$;
revoke all on function health_private.public_capability_rows() from public,anon,authenticated;
grant execute on function health_private.public_capability_rows() to anon,authenticated;
create or replace view public.public_capabilities with (security_barrier=true,security_invoker=true) as
select clinic_id,capability,status from health_private.public_capability_rows();