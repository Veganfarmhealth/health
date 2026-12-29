-- Developer C: independent Trust Score appeals. A reviewer cannot adjudicate
-- an appeal against their own reliability adjustment.
-- Direct access stays revoked; enforce at the table boundary so security-definer
-- RPC changes cannot accidentally bypass this reviewer-conflict rule.
create function health_private.a11_enforce_independent_appeal()
returns trigger language plpgsql security definer set search_path='' as $body$
declare original_actor uuid;
begin
 if old.status='pending' and new.status in ('accepted','rejected') then
  select e.created_by into original_actor
  from health_private.a11_trust_events e where e.id=new.event_id;
  if original_actor is null or original_actor=(select auth.uid())
    or new.reviewed_by is distinct from (select auth.uid()) then
   raise exception 'Independent authenticated reviewer required for reliability appeal';
  end if;
 end if;
 return new;
end $body$;
revoke all on function health_private.a11_enforce_independent_appeal() from public,anon,authenticated;
create trigger a11_independent_reliability_appeal
 before update of status on health_private.a11_trust_appeals
 for each row execute function health_private.a11_enforce_independent_appeal();
comment on function health_private.a11_enforce_independent_appeal() is
 'Prevents reliability event creator from adjudicating the associated customer appeal.';
