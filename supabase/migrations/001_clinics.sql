begin;
create table public.admin_users (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
create function public.is_health_admin() returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from public.admin_users where user_id = auth.uid()) $$;
revoke all on function public.is_health_admin() from public;
grant execute on function public.is_health_admin() to authenticated;
create table public.clinics (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 200),
 doctor_details text not null default '',
 address text not null, city text not null, state text not null,
 pin_code text not null check(pin_code ~ '^[0-9]{6}$'),
 phone text not null, whatsapp text,
 latitude double precision not null check(latitude between -90 and 90),
 longitude double precision not null check(longitude between -180 and 180),
 consultation_fee_paise integer not null check(consultation_fee_paise >= 0),
 services text[] not null default '{}', species text[] not null default '{}',
 opening_hours text not null default '', description text not null default '',
 published boolean not null default false,
 created_at timestamptz not null default now()
);
alter table public.clinics enable row level security;
revoke all on public.clinics from anon, authenticated;
grant select on public.clinics to anon, authenticated;
grant insert, update, delete on public.clinics to authenticated;
create policy public_published_clinics on public.clinics for select to anon, authenticated using (published);
create policy admin_read_clinics on public.clinics for select to authenticated using (public.is_health_admin());
create policy admin_insert_clinics on public.clinics for insert to authenticated with check (public.is_health_admin());
create policy admin_update_clinics on public.clinics for update to authenticated using (public.is_health_admin()) with check (public.is_health_admin());
create policy admin_delete_clinics on public.clinics for delete to authenticated using (public.is_health_admin());
create index clinics_city_idx on public.clinics(city) where published;
create index clinics_pin_idx on public.clinics(pin_code) where published;
commit;
