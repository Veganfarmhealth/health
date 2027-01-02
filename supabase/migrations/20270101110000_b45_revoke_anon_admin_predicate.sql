-- B-45: remove the legacy anonymous EXECUTE grant from the admin predicate.
-- C's existing clinic policies use health_private.is_health_admin(), not public.is_health_admin().
-- Preserve authenticated compatibility while removing public/anonymous execution.
revoke all on function health_private.is_health_admin() from public,anon;
grant execute on function health_private.is_health_admin() to authenticated;
comment on function health_private.is_health_admin() is
 'Legacy admin predicate retained for authenticated callers only. Anonymous execution is revoked by B-45.';
