-- B05 Storage security: existing-JWT restrictions also apply to Supabase Storage.
-- Public-table account policies do not cover storage.objects (different schema).
-- This cannot revoke an already-issued bearer signed URL; document separately.
drop policy if exists health_account_active_storage_gate on storage.objects;
create policy health_account_active_storage_gate
on storage.objects as restrictive for all to authenticated
using((select health_private.health_account_usable()))
with check((select health_private.health_account_usable()));

-- The existing ownership SECURITY DEFINER helper bypasses customer_animals RLS.
-- Deny even a previously issued JWT when its account is restricted.
create or replace function public.vfh_medical_object_owned(p_path text)
returns boolean language sql stable security definer set search_path='' as $body$
 select (select auth.uid()) is not null
   and health_private.health_account_usable()
   and (storage.foldername(p_path))[1]=(select auth.uid())::text
   and (storage.foldername(p_path))[2] is not null
   and exists(select 1 from public.customer_animals a
              where a.id::text=(storage.foldername(p_path))[2]
                and a.user_id=(select auth.uid()))
   and p_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\.(pdf|jpg|png)$'
$body$;
revoke all on function public.vfh_medical_object_owned(text) from public,anon;
grant execute on function public.vfh_medical_object_owned(text) to authenticated;

comment on function public.vfh_medical_object_owned(text) is
 'Current owner and usable-account gate for private medical objects. Suspended/banned JWTs fail; previously issued signed URLs require independent revocation.';
