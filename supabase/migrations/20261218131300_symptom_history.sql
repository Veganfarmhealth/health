create table public.symptom_history (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 species text not null check (species in ('Dog','Cat','Bird','Cow','Other')),
 symptoms text not null check (char_length(btrim(symptoms)) between 1 and 2000),
 urgent boolean not null,
 duration text not null check (duration in ('unknown','today','longer'))
);
alter table public.symptom_history enable row level security;
revoke all on public.symptom_history from public, anon, authenticated;
grant select, insert, delete on public.symptom_history to authenticated;
create index symptom_history_owner_created on public.symptom_history(user_id, created_at desc);
create policy symptom_history_read on public.symptom_history for select to authenticated using ((select auth.uid()) = user_id);
create policy symptom_history_insert on public.symptom_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy symptom_history_delete on public.symptom_history for delete to authenticated using ((select auth.uid()) = user_id);