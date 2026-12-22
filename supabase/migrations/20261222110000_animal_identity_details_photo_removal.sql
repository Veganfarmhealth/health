-- Feature 12: optional animal identity attributes and owner-controlled photo removal.
-- Applied only in disposable/approved QA until release authorization.
alter table public.customer_animals
 add column breed text,
 add column approximate_age_months integer,
 add column date_of_birth date,
 add column sex text,
 add column identifying_marks text,
 add constraint animal_identity_breed_valid
  check(breed is null or (char_length(btrim(breed)) between 1 and 80)),
 add constraint animal_identity_age_valid
  check(approximate_age_months is null or approximate_age_months between 0 and 600),
 add constraint animal_identity_birth_valid
  check(date_of_birth is null or (date_of_birth between date '1900-01-01' and current_date)),
 add constraint animal_identity_age_exclusive
  check(approximate_age_months is null or date_of_birth is null),
 add constraint animal_identity_sex_valid
  check(sex is null or sex in ('male','female','unknown')),
 add constraint animal_identity_marks_valid
  check(identifying_marks is null or char_length(btrim(identifying_marks)) between 1 and 240);

-- The existing own_animals RLS policy restricts UPDATE to the current owner.
-- Only a current owner may unlink a photo; never delete another owner's object.
create function public.clear_animal_identity_photo(p_animal_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare old_path text;
begin
 if auth.uid() is null or p_animal_id is null then
  raise exception 'Signed-in animal owner required';
 end if;
 perform 1 from public.customer_animals a
  where a.id=p_animal_id and a.user_id=auth.uid() for update;
 if not found then
  raise exception 'Current animal owner required';
 end if;
 delete from public.animal_identity_photos p
  where p.animal_id=p_animal_id and p.owner_user_id=auth.uid()
  returning p.storage_path into old_path;
 return coalesce(old_path,'');
end $$;
revoke all on function public.clear_animal_identity_photo(uuid) from public, anon;
grant execute on function public.clear_animal_identity_photo(uuid) to authenticated;
