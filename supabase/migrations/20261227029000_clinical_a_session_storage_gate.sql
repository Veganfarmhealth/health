-- A-06 final acceptance: pre-existing GoTrue JWTs must not preserve sensitive
-- data/Storage access when their server-side auth.sessions row is terminated.
-- Supabase docs: session_id uniquely identifies auth.sessions.id; JWTs themselves
-- can remain cryptographically valid until exp, even after sign out.
create or replace function health_private.health_account_usable()
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null
 and (auth.jwt()->>'session_id') ~ '^[0-9a-f-]{36}$'
 and exists(
  select 1 from auth.sessions s
  where s.id=(auth.jwt()->>'session_id')::uuid
    and s.user_id=(select auth.uid())
 )
 and not exists(
  select 1 from public.health_account_enforcements e
  where e.user_id=(select auth.uid())
   and e.enforcement_status in ('suspended','permanently_banned')
 );
$body$;
revoke all on function health_private.health_account_usable() from public,anon;
grant execute on function health_private.health_account_usable() to authenticated;

-- All private animal image buckets must revalidate a currently alive GoTrue
-- session and deny any Storage operation other than listed authenticated reads
-- and essential object upload/list/delete-metadata checks.
-- In particular, Storage createSignedUrl is NOT approved: capability URLs
-- cannot be individually revoked by removing clinic/caregiver permissions.
create policy vfh_sensitive_storage_live_session_and_no_sign
on storage.objects as restrictive for select to authenticated
using (
 bucket_id not in (
  'vfh-medical-private',
  'vfh-animal-photo-private',
  'vfh-recovery-photos-private'
 )
 or (
  health_private.health_account_usable()
  and public.vfh_medical_storage_operation(array[
   'object.upload',
   'object.list',
   'object.list_v2',
   'object.delete_many',
   'object.get_authenticated_info',
   'object.get_authenticated'
  ])
 )
);

comment on function health_private.health_account_usable() is
 'Current real auth.sessions row, signed-in user, and active account required. Old signed JWT loses RLS access immediately after session deletion or platform suspension.';
comment on policy vfh_sensitive_storage_live_session_and_no_sign on storage.objects is
 'Deny signed URL creation from private medical and animal photo buckets; permit authenticated Storage operations only with live GoTrue session. Existing signed URLs issued before this policy are NOT retrospectively revocable.';
