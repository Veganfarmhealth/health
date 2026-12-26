-- Owner-entered vaccination history; no automatic clinical or caregiver access.
create table public.animal_vaccinations (
 id uuid primary key default gen_random_uuid(),
 animal_id uuid not null references public.customer_animals(id) on delete cascade,
 recorded_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
 vaccine text not null check (char_length(btrim(vaccine)) between 1 and 120),
 administered_on date not null check (administered_on <= current_date),
 reminder_on date check (reminder_on >= administered_on),
 created_at timestamptz not null default now()
);
alter table public.animal_vaccinations enable row level security;
revoke all on public.animal_vaccinations from public, anon, authenticated;
grant select, insert, delete on public.animal_vaccinations to authenticated;
create policy vaccination_read on public.animal_vaccinations for select to authenticated using (recorded_by=auth.uid() and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=auth.uid()));
create policy vaccination_insert on public.animal_vaccinations for insert to authenticated with check (recorded_by=auth.uid() and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=auth.uid()));
create policy vaccination_delete on public.animal_vaccinations for delete to authenticated using (recorded_by=auth.uid() and exists(select 1 from public.customer_animals a where a.id=animal_id and a.user_id=auth.uid()));
