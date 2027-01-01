-- B-45: remove the legacy anonymous EXECUTE grant from the admin predicate.
-- Preserve the authenticated compatibility call used by the original clinic policies.
revoke all on function public.is_health_admin() from public,anon;
grant execute on function public.is_health_admin() to authenticated;
notify pgrst, 'reload schema';
comment on function public.is_health_admin() is
 'Legacy admin predicate retained for authenticated callers only. Anonymous execution is revoked by B-45.';
