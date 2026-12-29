-- Feature 12: one private identity photograph per current customer-owned animal.
-- QA only; images are not publicly browsable, shared, signed or medically verified.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('vfh-animal-photo-private','vfh-animal-photo-private',false,2097152,
 array['image/jpeg','image/png']::text[]) on conflict(id) do nothing;

create function public.vfh_animal_photo_owned(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg)$'
 and (storage.foldername(p_path))[1]=auth.uid()::text
 and exists(select 1 from public.customer_animals a
  where a.user_id=auth.uid() and a.id::text=(storage.foldername(p_path))[2]);
$$;
revoke all on function public.vfh_animal_photo_owned(text) from public,anon;
grant execute on function public.vfh_animal_photo_owned(text) to authenticated;

create policy vfh_animal_photo_select on storage.objects for select to authenticated
 using(bucket_id='vfh-animal-photo-private' and public.vfh_animal_photo_owned(name));
create policy vfh_animal_photo_insert on storage.objects for insert to authenticated
 with check(bucket_id='vfh-animal-photo-private' and public.vfh_animal_photo_owned(name));
create policy vfh_animal_photo_delete on storage.objects for delete to authenticated
 using(bucket_id='vfh-animal-photo-private' and public.vfh_animal_photo_owned(name));
-- UPDATE/overwrite and anonymous access deliberately absent.

create table public.animal_identity_photos(
 animal_id uuid primary key references public.customer_animals(id) on delete cascade,
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 storage_path text not null unique,
 content_type text not null check(content_type in ('image/jpeg','image/png')),
 file_size_bytes integer not null check(file_size_bytes between 1 and 2097152),
 updated_at timestamptz not null default now(),
 check(storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg)$'),
 check(storage_path like owner_user_id::text||'/'||animal_id::text||'/%')
);
alter table public.animal_identity_photos enable row level security;
revoke all on public.animal_identity_photos from public,anon,authenticated;
grant select on public.animal_identity_photos to authenticated;
create policy animal_identity_photo_owner_read on public.animal_identity_photos
 for select to authenticated using(
  owner_user_id=auth.uid()
  and exists(select 1 from public.customer_animals a
   where a.id=animal_id and a.user_id=auth.uid())
 );

-- Metadata can change ONLY after a genuine Storage upload by the current owner.
-- The caller cannot assign another owner, animal or missing Storage path.
create function public.set_animal_identity_photo(
 p_animal_id uuid,p_storage_path text,p_content_type text,p_file_size integer)
returns text language plpgsql security definer set search_path='' as $$
declare previous_path text; actual_mime text; actual_size bigint;
begin
 if auth.uid() is null or p_animal_id is null or p_storage_path is null
  or p_content_type not in ('image/png','image/jpeg')
  or p_file_size is null or p_file_size not between 1 and 2097152
  or not public.vfh_animal_photo_owned(p_storage_path)
  or (p_content_type='image/png' and right(p_storage_path,4)<>'.png')
  or (p_content_type='image/jpeg' and right(p_storage_path,4)<>'.jpg')
 then raise exception 'Authenticated current animal owner and valid private image required';end if;
 perform 1 from public.customer_animals a
  where a.id=p_animal_id and a.user_id=auth.uid() for update;
 if not found or (storage.foldername(p_storage_path))[2]<>p_animal_id::text then
  raise exception 'Current owner and matching animal required';end if;
 select o.metadata->>'mimetype',nullif(o.metadata->>'size','')::bigint
 into actual_mime,actual_size
 from storage.objects o where o.bucket_id='vfh-animal-photo-private'
  and o.name=p_storage_path;
 if not found or actual_mime is distinct from p_content_type
  or actual_size is distinct from p_file_size::bigint then
  raise exception 'Uploaded private photo metadata does not match';end if;
 select storage_path into previous_path from public.animal_identity_photos
  where animal_id=p_animal_id for update;
 insert into public.animal_identity_photos
  (animal_id,owner_user_id,storage_path,content_type,file_size_bytes)
 values(p_animal_id,auth.uid(),p_storage_path,p_content_type,p_file_size)
 on conflict(animal_id) do update
 set owner_user_id=excluded.owner_user_id,storage_path=excluded.storage_path,
 content_type=excluded.content_type,file_size_bytes=excluded.file_size_bytes,
 updated_at=now();
 return coalesce(previous_path,'');
end $$;
revoke all on function public.set_animal_identity_photo(uuid,text,text,integer) from public,anon;
grant execute on function public.set_animal_identity_photo(uuid,text,text,integer) to authenticated;
comment on table public.animal_identity_photos is 'Current-owner-only photo, without public URL, clinic sharing or diagnostic claims. Real uploads require file-scanning and retention approval before production.';
