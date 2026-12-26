-- Feature 12: race-safe owner photo unlink after successful Storage API deletion.
-- Storage bytes must be deleted via Storage API, never SQL.
-- The conditional RPC prevents a delayed cleanup from detaching a newer photo
-- uploaded by the same owner in another browser/tab.
create function public.clear_animal_identity_photo_if_path(p_animal_id uuid,p_expected_path text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_animal_id is null or p_expected_path is null
    or length(p_expected_path)>200 then
  raise exception 'Authenticated animal owner and expected photo path required';
 end if;
 perform 1 from public.customer_animals a
 where a.id=p_animal_id and a.user_id=auth.uid() for update;
 if not found then raise exception 'Current animal owner required';end if;
 delete from public.animal_identity_photos p
 where p.animal_id=p_animal_id and p.owner_user_id=auth.uid()
   and p.storage_path=p_expected_path;
 return found;
end $$;
revoke all on function public.clear_animal_identity_photo_if_path(uuid,text) from public,anon;
grant execute on function public.clear_animal_identity_photo_if_path(uuid,text) to authenticated;
comment on function public.clear_animal_identity_photo_if_path(uuid,text) is
 'Called after owner Storage API removal. Exact path guard prevents stale deletion from unbinding a newly replaced photo. This RPC never deletes Storage bytes.';
