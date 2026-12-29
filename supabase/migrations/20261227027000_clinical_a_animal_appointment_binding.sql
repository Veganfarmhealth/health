-- A-06: explicit and immutable animal-to-appointment ownership linkage.
-- Historical name-only appointments remain untouched (animal_id NULL); never
-- guess an animal from a duplicate display name or silently migrate old rows.
alter table public.appointment_requests
 add column animal_id uuid references public.customer_animals(id) on delete restrict;
create index clinical_a_appointment_by_owned_animal
 on public.appointment_requests(user_id,animal_id,requested_at desc)
 where animal_id is not null;

create function health_private.guard_clinical_appointment_animal()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if tg_op='UPDATE' and
  (old.animal_id is distinct from new.animal_id or old.user_id is distinct from new.user_id)
 then raise exception 'Existing appointment animal and account cannot be reassigned';end if;
 if new.animal_id is not null then
  if new.rescue_case is true then raise exception 'Ownerless rescue visits have no claimed animal owner';end if;
  perform 1 from public.customer_animals a where a.id=new.animal_id and a.user_id=new.user_id
   for key share;
  if not found then raise exception 'Booking animal must belong to the appointment owner';end if;
 end if;
 return new;
end $body$;
revoke all on function health_private.guard_clinical_appointment_animal()
 from public,anon,authenticated;
create trigger clinical_a_immutable_appointment_animal
before insert or update of animal_id,user_id,rescue_case
on public.appointment_requests for each row
execute function health_private.guard_clinical_appointment_animal();
comment on column public.appointment_requests.animal_id is
 'Verified current-owner animal UUID for new bookings. NULL preserves legacy and rescue cases; display-name matching is not treated as ownership proof.';
