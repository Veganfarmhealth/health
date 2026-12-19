create table public.professional_preferences(user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,language text not null default 'en' check(language in ('en','hi')),appointments boolean not null default true,schedule boolean not null default true,profile boolean not null default true,rescue boolean not null default true,pricing boolean not null default true);
alter table public.professional_preferences enable row level security;
revoke all on public.professional_preferences from public,anon,authenticated;
grant select on public.professional_preferences to authenticated;
grant insert(language,appointments,schedule,profile,rescue,pricing),update(language,appointments,schedule,profile,rescue,pricing) on public.professional_preferences to authenticated;
create policy preferences_read on public.professional_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy preferences_insert on public.professional_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy preferences_update on public.professional_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));