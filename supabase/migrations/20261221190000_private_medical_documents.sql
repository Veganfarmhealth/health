-- Feature 13 Stage 1A: owner-only private medical documents.
-- Do not allow public/signed access or any professional sharing in this stage.
-- Storage assets and metadata are both protected by verified owner/animal RLS.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vfh-medical-private','vfh-medical-private',false,5242880,
  array['application/pdf','image/jpeg','image/png']::text[])
on conflict(id) do nothing;

create table public.animal_medical_documents(
 id uuid primary key default pg_catalog.gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 storage_path text not null unique,
 document_kind text not null check(document_kind in ('prescription','report','vaccination','other')),
 display_name text not null check(length(btrim(display_name)) between 1 and 120),
 content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png')),
 file_size_bytes integer not null check(file_size_bytes between 1 and 5242880),
 created_at timestamptz not null default now(),
 check(storage_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\.(pdf|jpg|png)$'),
 check(storage_path like user_id::text||'/'||animal_id::text||'/%')
);
alter table public.animal_medical_documents enable row level security;
revoke all on public.animal_medical_documents from public,anon,authenticated;
grant select,insert,delete on public.animal_medical_documents to authenticated;
create policy animal_medical_owner_select on public.animal_medical_documents
 for select to authenticated using (
  user_id=(select auth.uid()) and exists(select 1 from public.customer_animals a
   where a.id=animal_id and a.user_id=(select auth.uid()))
 );
create policy animal_medical_owner_insert on public.animal_medical_documents
 for insert to authenticated with check(
  user_id=(select auth.uid()) and exists(select 1 from public.customer_animals a
   where a.id=animal_id and a.user_id=(select auth.uid()))
 );
create policy animal_medical_owner_delete on public.animal_medical_documents
 for delete to authenticated using (
  user_id=(select auth.uid()) and exists(select 1 from public.customer_animals a
   where a.id=animal_id and a.user_id=(select auth.uid()))
 );

-- A private bucket alone is insufficient: apply per-animal ownership to every object.
-- Never allow overwrites (UPDATE), public reads or object access across user folders.
create policy vfh_medical_storage_owner_select on storage.objects
 for select to authenticated using (
 bucket_id='vfh-medical-private'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.customer_animals a where a.user_id=(select auth.uid())
  and a.id::text=(storage.foldername(name))[2])
 );
create policy vfh_medical_storage_owner_insert on storage.objects
 for insert to authenticated with check (
 bucket_id='vfh-medical-private'
 and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\.(pdf|jpg|png)$'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.customer_animals a where a.user_id=(select auth.uid())
  and a.id::text=(storage.foldername(name))[2])
 );
create policy vfh_medical_storage_owner_delete on storage.objects
 for delete to authenticated using (
 bucket_id='vfh-medical-private'
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.customer_animals a where a.user_id=(select auth.uid())
  and a.id::text=(storage.foldername(name))[2])
 );
