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
 if tg_op='INSERT' then
  delete from auth.sessions where user_id=new.user_id;
 elsif old.enforcement_status is distinct from new.enforcement_status then
  -- Revoke on restriction AND on reinstatement. Sessions created while an
  -- account was restricted must not become usable when the status returns active.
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
 'B-40: every account-enforcement status transition revokes all GoTrue sessions and refresh tokens. Reinstatement never revives pre-existing or during-suspension sessions; fresh authentication is required.';
