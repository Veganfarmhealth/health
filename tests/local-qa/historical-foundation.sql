-- Reconstructed disposable foundation for the three hosted history records
-- that have no standalone repository migration:
-- verified_owner_admin, customer_profiles_and_animals, appointment_requests.
-- This is a local replay fixture, NOT a schema export or proof of hosted equivalence.
-- Applied after 001_clinics.sql and before the 27 timestamped legacy migrations.

begin;

create schema health_private;
grant usage on schema health_private to authenticated;
create function health_private.is_health_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists(select 1 from public.admin_users where user_id = auth.uid())
$fn$;
revoke all on function health_private.is_health_admin() from public;
grant execute on function health_private.is_health_admin() to authenticated;

create function public.assign_owner_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(new.email) = 'qa-owner@example.invalid'
     and new.email_confirmed_at is not null then
    insert into public.admin_users(user_id)
    values (new.id)
    on conflict do nothing;
  else
    delete from public.admin_users where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.assign_owner_admin() from public, anon, authenticated;
create trigger health_owner_verified
after insert or update of email, email_confirmed_at on auth.users
for each row execute function public.assign_owner_admin();

create table public.customer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  city text,
  created_at timestamptz not null default now()
);
create table public.customer_animals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  species text not null,
  notes text,
  created_at timestamptz not null default now()
);
alter table public.customer_profiles enable row level security;
alter table public.customer_animals enable row level security;
revoke all on public.customer_profiles, public.customer_animals from anon;
grant select, insert, update, delete on public.customer_profiles, public.customer_animals to authenticated;
create policy own_profile on public.customer_profiles
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy own_animals on public.customer_animals
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table public.appointment_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  clinic_id uuid not null references public.clinics(id),
  animal_name text not null,
  reason text not null,
  requested_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.appointment_requests enable row level security;
revoke all on public.appointment_requests from anon, authenticated;
grant select, insert on public.appointment_requests to authenticated;
create policy appointment_read on public.appointment_requests
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_health_admin()));
create policy appointment_request on public.appointment_requests
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and requested_at > now()
    and exists (
      select 1 from public.clinics c
      where c.id = clinic_id and c.published
    )
  );

commit;
