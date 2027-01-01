-- B-40: revoke existing GoTrue sessions on suspension or permanent ban.
-- Reinstatement never revives old browser sessions or refresh tokens; the user
-- must complete a fresh authentication flow after an administrator restores access.
create or replace function health_private.revoke_sessions_on_account_restriction()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if new.enforcement_status in ('suspended','permanently_banned')
   and (tg_op='INSERT' or old.enforcement_status is distinct from new.enforcement_status) then
  delete from auth.sessions where user_id=new.user_id;
 end if;
 return new;
end;
$$;

revoke all on function health_private.revoke_sessions_on_account_restriction()
 from public,anon,authenticated;

drop trigger if exists health_revoke_sessions_on_restriction
 on public.health_account_enforcements;

create trigger health_revoke_sessions_on_restriction
after insert or update of enforcement_status
on public.health_account_enforcements
for each row
execute function health_private.revoke_sessions_on_account_restriction();

comment on function health_private.revoke_sessions_on_account_restriction() is
 'B-40: suspended/permanently banned accounts lose all existing GoTrue sessions and refresh tokens. Restoring account status never recreates those sessions; fresh authentication is required.';
