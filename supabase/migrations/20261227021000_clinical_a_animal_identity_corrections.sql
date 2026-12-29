-- Clinical A Feature 12: complete immutable audit of all customer animal identity edits.
-- Existing owner RLS remains the gate for direct edits; this also audits that older route.
create table public.animal_identity_correction_audit (
 id bigint generated always as identity primary key,
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 corrected_at timestamptz not null default now(),
 previous_identity jsonb not null,
 corrected_identity jsonb not null
);
create index animal_identity_audit_animal_time
 on public.animal_identity_correction_audit(animal_id,corrected_at desc,id desc);
alter table public.animal_identity_correction_audit enable row level security;
revoke all on public.animal_identity_correction_audit from public,anon,authenticated;
grant select on public.animal_identity_correction_audit to authenticated;
create policy identity_correction_current_owner_read
 on public.animal_identity_correction_audit for select to authenticated
 using(health_private.health_account_usable() and exists (
  select 1 from public.customer_animals a
  where a.id=animal_id and a.user_id=(select auth.uid())
 ));

create function health_private.record_customer_animal_identity_change()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if row(old.name,old.species,old.breed,old.approximate_age_months,
        old.date_of_birth,old.sex,old.identifying_marks)
    is distinct from
    row(new.name,new.species,new.breed,new.approximate_age_months,
        new.date_of_birth,new.sex,new.identifying_marks) then
  insert into public.animal_identity_correction_audit
   (animal_id,actor_id,previous_identity,corrected_identity)
  values (new.id,(select auth.uid()),
   pg_catalog.jsonb_build_object('name',old.name,'species',old.species,
    'breed',old.breed,'approximate_age_months',old.approximate_age_months,
    'date_of_birth',old.date_of_birth,'sex',old.sex,'identifying_marks',old.identifying_marks),
   pg_catalog.jsonb_build_object('name',new.name,'species',new.species,
    'breed',new.breed,'approximate_age_months',new.approximate_age_months,
    'date_of_birth',new.date_of_birth,'sex',new.sex,'identifying_marks',new.identifying_marks));
 end if;
 return new;
end $body$;
revoke all on function health_private.record_customer_animal_identity_change()
 from public,anon,authenticated;
create trigger audit_customer_animal_identity_change
 after update of name,species,breed,approximate_age_months,date_of_birth,sex,identifying_marks
 on public.customer_animals for each row
 execute function health_private.record_customer_animal_identity_change();

-- RPC offers one validated, atomic correction and never accepts owner_user_id or health_id.
create function public.correct_animal_identity(
 p_animal uuid,p_name text,p_species text,p_breed text,
 p_age_months integer,p_dob date,p_sex text,p_marks text)
returns boolean language plpgsql security definer set search_path='' as $body$
begin
 if not health_private.health_account_usable() or p_animal is null then
  raise exception 'Active signed-in animal owner required';
 end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 80
 or p_species is null or length(btrim(p_species)) not between 2 and 80
 or (p_age_months is not null and p_dob is not null)
 then raise exception 'Invalid animal identity correction'; end if;
 perform 1 from public.customer_animals
 where id=p_animal and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Current owner permission required'; end if;
 update public.customer_animals
 set name=btrim(p_name),species=btrim(p_species),breed=nullif(btrim(p_breed),''),
     approximate_age_months=p_age_months,date_of_birth=p_dob,
     sex=p_sex,identifying_marks=nullif(btrim(p_marks),'')
 where id=p_animal and user_id=(select auth.uid());
 return true;
end $body$;
revoke all on function public.correct_animal_identity(uuid,text,text,text,integer,date,text,text)
 from public,anon;
grant execute on function public.correct_animal_identity(uuid,text,text,text,integer,date,text,text)
 to authenticated;
comment on table public.animal_identity_correction_audit is
 'Owner-private immutable before/after changes for every tracked animal identity update, including legacy direct edits.';
