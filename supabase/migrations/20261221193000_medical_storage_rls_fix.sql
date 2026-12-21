-- Storage upload authorization hardening for owner-controlled animal medical files.
-- Storage's underlying insert uses SELECT for returning the inserted row.
-- Ensure the real Storage service may evaluate owner permission consistently.
-- This migration retains owner-only scoping, protected bucket and no UPDATE grants.
drop policy if exists vfh_medical_storage_owner_insert on storage.objects;
create policy vfh_medical_storage_owner_insert on storage.objects
for insert to authenticated with check (
 bucket_id='vfh-medical-private'
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(
  select 1 from public.customer_animals a
   where a.user_id=(select auth.uid())
     and a.id::text=(storage.foldername(name))[2]
 )
);
-- Optional underlying Storage metadata columns are not publicly exposed.
-- This deliberately adds no public, anonymous or cross-owner read access.
