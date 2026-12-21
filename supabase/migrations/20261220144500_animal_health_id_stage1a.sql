-- Feature 12 Stage 1A: stable, owner-private Animal Health ID for existing customer animals.
-- This does not expose patient records, reveal owners, or authorize clinic access.
create table public.animal_health_ids (
 animal_id uuid primary key references public.customer_animals(id) on delete cascade,
 health_id text not null unique check (health_id ~ '^VFH-[0-9A-F]{32}$'),
 created_at timestamptz not null default now(),
 issued_by uuid not null references auth.users(id)
);
alter table public.animal_health_ids enable row level security;
revoke all on public.animal_health_ids from public,anon,authenticated;
grant select on public.animal_health_ids to authenticated;
create policy animal_health_ids_owner_read
on public.animal_health_ids for select to authenticated
using (exists (
 select 1 from public.customer_animals a
 where a.id=animal_id and a.user_id=(select auth.uid())
));

create function public.issue_animal_health_id(p_animal_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
 a public.customer_animals%rowtype;
 value text;
begin
 if auth.uid() is null or p_animal_id is null then
  raise exception 'Signed-in animal owner required';
 end if;
 select * into a from public.customer_animals where id=p_animal_id for update;
 if not found or a.user_id is distinct from auth.uid() then
  raise exception 'Animal record not owned by current account';
 end if;
 insert into public.animal_health_ids(animal_id,health_id,issued_by)
 values(p_animal_id,'VFH-'||upper(pg_catalog.encode(extensions.gen_random_bytes(16),'hex')),auth.uid())
 on conflict(animal_id) do nothing;
 select h.health_id into value from public.animal_health_ids h
 where h.animal_id=p_animal_id;
 if value is null then raise exception 'Unable to assign animal ID';end if;
 return value;
end $$;
revoke all on function public.issue_animal_health_id(uuid) from public,anon;
grant execute on function public.issue_animal_health_id(uuid) to authenticated;
