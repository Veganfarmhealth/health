-- Narrow compatibility policy for Supabase Storage INSERT/RETURNING owner-only.
-- Storage API's upload operation may check SELECT visibility when returning objects.
-- This does not grant anonymous access, cross-account visibility or public bucket.
create or replace function public.vfh_medical_object_owned(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select (select auth.uid()) is not null
   and (storage.foldername(p_path))[1]=(select auth.uid())::text
   and (storage.foldername(p_path))[2] is not null
   and exists (
     select 1 from public.customer_animals a
     where a.id::text=(storage.foldername(p_path))[2]
       and a.user_id=(select auth.uid())
   )
   and p_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\\.(pdf|jpg|png)$'
$$;
revoke all on function public.vfh_medical_object_owned(text) from public,anon;
grant execute on function public.vfh_medical_object_owned(text) to authenticated;
drop policy if exists vfh_medical_storage_owner_insert on storage.objects;
create policy vfh_medical_storage_owner_insert on storage.objects for insert to authenticated
with check(bucket_id='vfh-medical-private' and public.vfh_medical_object_owned(name));
drop policy if exists vfh_medical_storage_owner_select on storage.objects;
create policy vfh_medical_storage_owner_select on storage.objects for select to authenticated
using(bucket_id='vfh-medical-private' and public.vfh_medical_object_owned(name));
drop policy if exists vfh_medical_storage_owner_delete on storage.objects;
create policy vfh_medical_storage_owner_delete on storage.objects for delete to authenticated
using(bucket_id='vfh-medical-private' and public.vfh_medical_object_owned(name));
