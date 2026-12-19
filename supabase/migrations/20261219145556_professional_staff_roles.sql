alter table public.vetnow_staff add column professional_role text not null default 'legacy_staff' check (professional_role in ('legacy_staff','clinic_owner','veterinarian','clinic_administrator','receptionist'));
revoke update on public.vetnow_staff from public,anon,authenticated;
grant update (professional_role) on public.vetnow_staff to authenticated;
create policy staff_role_admin_update on public.vetnow_staff for update to authenticated using ((select health_private.is_health_admin())) with check ((select health_private.is_health_admin()));
comment on column public.vetnow_staff.professional_role is 'Platform-admin assigned role; legacy_staff preserves existing permissions without assigning an elevated professional title. Existing scheduling permissions remain unchanged.';
