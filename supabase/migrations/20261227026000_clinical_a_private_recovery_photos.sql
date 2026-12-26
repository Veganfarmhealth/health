-- A-06 Feature 13: private, authenticated, non-diagnostic recovery photographs.
-- Source images are never publicly addressable or shared by caregiver permission.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vfh-recovery-photos-private','vfh-recovery-photos-private',false,2097152,
 array['image/jpeg','image/png']::text[]) on conflict(id) do nothing;

create table public.animal_recovery_photos (
 id uuid primary key default extensions.gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 recovery_update_id uuid references public.animal_recovery_updates(id) on delete set null,
 stage text not null check(stage in ('before','during','after')),
 storage_path text not null unique,
 content_type text not null check(content_type in ('image/jpeg','image/png')),
 file_size_bytes integer not null check(file_size_bytes between 1 and 2097152),
 observation_note text check(observation_note is null or length(btrim(observation_note)) between 2 and 240),
 created_at timestamptz not null default now(),
 check(storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg)$'),
 check(storage_path like owner_user_id::text||'/'||animal_id::text||'/%')
);
create index animal_recovery_photos_private_history on public.animal_recovery_photos(animal_id,created_at desc);
alter table public.animal_recovery_photos enable row level security;
revoke all on public.animal_recovery_photos from public,anon,authenticated;
grant select on public.animal_recovery_photos to authenticated;
create policy recovery_photo_owner_read on public.animal_recovery_photos for select to authenticated
 using(health_private.health_account_usable()
  and owner_user_id=(select auth.uid())
  and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=owner_user_id));
create policy recovery_photo_consented_vet_read on public.animal_recovery_photos for select to authenticated
 using(health_private.health_account_usable() and public.vfh_vet_can_read_recovery(animal_id));

-- Path ownership is checked against the live animal owner, not user metadata or a stale JWT claim.
create function public.vfh_recovery_photo_owned(p_path text)
returns boolean language sql stable security definer set search_path='' as $body$
 select health_private.health_account_usable()
  and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg)$'
  and (storage.foldername(p_path))[1]=(select auth.uid())::text
  and exists(select 1 from public.customer_animals a
   where a.user_id=(select auth.uid())
    and a.id::text=(storage.foldername(p_path))[2]);
$body$;
revoke all on function public.vfh_recovery_photo_owned(text) from public,anon;
grant execute on function public.vfh_recovery_photo_owned(text) to authenticated;

create policy vfh_recovery_photo_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id='vfh-recovery-photos-private'
  and public.vfh_recovery_photo_owned(name));
create policy vfh_recovery_photo_owner_delete on storage.objects for delete to authenticated
 using(bucket_id='vfh-recovery-photos-private'
  and public.vfh_recovery_photo_owned(name));
create policy vfh_recovery_photo_private_read on storage.objects for select to authenticated
 using(bucket_id='vfh-recovery-photos-private'
  and health_private.health_account_usable()
  and (public.vfh_recovery_photo_owned(name)
  or exists(select 1 from public.animal_recovery_photos p
     where p.storage_path=storage.objects.name
      and public.vfh_vet_can_read_recovery(p.animal_id))));
-- Deliberately no UPDATE/upsert or anon access. Vet Storage reads re-evaluate live consent.

create table public.animal_recovery_photo_audit(
 id bigint generated always as identity primary key,
 photo_id uuid not null,
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 event_kind text not null check(event_kind in ('created','removed')),
 event_at timestamptz not null default now()
);
alter table public.animal_recovery_photo_audit enable row level security;
revoke all on public.animal_recovery_photo_audit from public,anon,authenticated;
grant select on public.animal_recovery_photo_audit to authenticated;
create policy recovery_photo_audit_owner_only on public.animal_recovery_photo_audit
 for select to authenticated using(health_private.health_account_usable()
 and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=(select auth.uid())));

-- A narrow RPC verifies real Storage bytes+metadata and records the owner's observation.
create function public.record_animal_recovery_photo(
 p_animal uuid,p_path text,p_mime text,p_size integer,p_stage text,p_note text,
 p_update uuid default null)
returns uuid language plpgsql security definer set search_path='' as $body$
declare photo uuid; actual_mime text; actual_size bigint; owner uuid:=(select auth.uid());
begin
 if not health_private.health_account_usable()
  or p_animal is null or p_path is null or not public.vfh_recovery_photo_owned(p_path)
  or (storage.foldername(p_path))[2] is distinct from p_animal::text
  or p_stage not in ('before','during','after') or p_mime not in ('image/png','image/jpeg')
  or p_size is null or p_size not between 1 and 2097152
  or (p_mime='image/png' and right(p_path,4)<>'.png')
  or (p_mime='image/jpeg' and right(p_path,4)<>'.jpg')
  or (p_note is not null and length(btrim(p_note)) not between 2 and 240)
 then raise exception 'Current animal owner, valid private image and recovery stage required';end if;
 perform 1 from public.customer_animals a where a.id=p_animal and a.user_id=owner for update;
 if not found then raise exception 'Current animal owner required';end if;
 if p_update is not null and not exists(select 1 from public.animal_recovery_updates u
  where u.id=p_update and u.animal_id=p_animal and u.author_id=owner)
 then raise exception 'Matching owner recovery observation required';end if;
 if (select count(*) from public.animal_recovery_photos where animal_id=p_animal)>=60
 then raise exception 'Maximum 60 recovery photos per animal reached';end if;
 select o.metadata->>'mimetype',nullif(o.metadata->>'size','')::bigint
 into actual_mime,actual_size from storage.objects o
 where o.bucket_id='vfh-recovery-photos-private' and o.name=p_path;
 if not found or actual_mime is distinct from p_mime or actual_size is distinct from p_size::bigint
 then raise exception 'Uploaded private Storage image metadata mismatch';end if;
 insert into public.animal_recovery_photos
 (animal_id,owner_user_id,recovery_update_id,stage,storage_path,content_type,file_size_bytes,observation_note)
 values(p_animal,owner,p_update,p_stage,p_path,p_mime,p_size,nullif(btrim(p_note),''))
 returning id into photo;
 insert into public.animal_recovery_photo_audit(photo_id,animal_id,actor_id,event_kind)
 values(photo,p_animal,owner,'created');
 return photo;
end $body$;
revoke all on function public.record_animal_recovery_photo(uuid,text,text,integer,text,text,uuid)
 from public,anon;
grant execute on function public.record_animal_recovery_photo(uuid,text,text,integer,text,text,uuid)
 to authenticated;

-- Delete only after removing the exact object through the official Storage API.
create function public.unlink_animal_recovery_photo(p_photo uuid,p_expected_path text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare record public.animal_recovery_photos%rowtype;
begin
 if not health_private.health_account_usable() or p_photo is null
  or p_expected_path is null then raise exception 'Current signed-in owner required';end if;
 select p.* into record from public.animal_recovery_photos p
 join public.customer_animals a on a.id=p.animal_id
 where p.id=p_photo and p.storage_path=p_expected_path
  and p.owner_user_id=(select auth.uid()) and a.user_id=(select auth.uid()) for update of p;
 if not found then raise exception 'Current owner and matching photograph required';end if;
 if exists(select 1 from storage.objects o where o.bucket_id='vfh-recovery-photos-private'
   and o.name=record.storage_path)
 then raise exception 'Delete the exact private Storage object before unlinking metadata';end if;
 delete from public.animal_recovery_photos where id=record.id;
 insert into public.animal_recovery_photo_audit(photo_id,animal_id,actor_id,event_kind)
 values(record.id,record.animal_id,(select auth.uid()),'removed');
 return true;
end $body$;
revoke all on function public.unlink_animal_recovery_photo(uuid,text) from public,anon;
grant execute on function public.unlink_animal_recovery_photo(uuid,text) to authenticated;
comment on table public.animal_recovery_photos is
 'Owner-uploaded private recovery images with before/during/after tags. Vet read only during current owner consent; no caregiver, public URL or automated diagnosis.';
