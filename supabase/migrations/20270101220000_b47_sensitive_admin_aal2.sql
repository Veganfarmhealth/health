-- B-47: focused server-enforced AAL2 on high-impact administrator operations.
-- This is forward-only and limited to existing SQL RPCs and RLS policies.
-- Ordinary users, clinic staff, emergency workflows and admin role bootstrap retain
-- their existing separate authorization rules. Unrelated functions are unchanged.
-- Disposable local acceptance is mandatory before C selectively integrates.

-- Preserve the exact existing validation, senior-role and audit behavior for decide_health_account_enforcement.
create or replace function public.decide_health_account_enforcement(
 p_target_user uuid,p_new_status text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare current_status text; senior boolean;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Platform administrator permission required'; end if;
 if p_target_user is null or p_target_user=(select auth.uid()) then
  raise exception 'A separate registered account is required'; end if;
 if p_new_status is null or p_new_status not in ('active','suspended','permanently_banned') then
  raise exception 'Unsupported enforcement decision'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 15 and 2000 then
  raise exception 'A substantive private reason is required'; end if;
 if not exists(select 1 from auth.users where id=p_target_user) then
  raise exception 'Target user not found'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_target_user::text, 92873));
 select e.enforcement_status into current_status
  from public.health_account_enforcements e where e.user_id=p_target_user for update;
 current_status:=coalesce(current_status,'active');
 if current_status=p_new_status then raise exception 'No change in enforcement status'; end if;
 senior:=health_private.is_senior_account_enforcer();
 if (p_new_status='permanently_banned' or current_status='permanently_banned'
   or exists(select 1 from public.admin_users a where a.user_id=p_target_user)
   or exists(select 1 from health_private.senior_account_enforcers a where a.user_id=p_target_user))
   and not senior then
  raise exception 'Independent senior administrator permission required';
 end if;
 insert into public.health_account_enforcements(user_id,enforcement_status,decided_by,reason,updated_at)
 values(p_target_user,p_new_status,(select auth.uid()),btrim(p_reason),now())
 on conflict(user_id) do update set
 enforcement_status=excluded.enforcement_status,decided_by=excluded.decided_by,
 reason=excluded.reason,updated_at=excluded.updated_at;
 insert into public.health_account_enforcement_audit
  (user_id,actor_id,previous_status,next_status,reason)
 values(p_target_user,(select auth.uid()),current_status,p_new_status,btrim(p_reason));
 if p_new_status<>'active' then
  -- No implicit reactivation of clinic memberships after restoring an account.
  delete from public.vetnow_staff where user_id=p_target_user;
  update public.professional_staff_invitations set revoked_at=now()
   where user_id=p_target_user and accepted_at is null and revoked_at is null;
 end if;
 return true;
end $body$;

-- Preserve the exact existing validation, senior-role and audit behavior for admin_health_privacy_queue.
create or replace function public.admin_health_privacy_queue(p_state text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare rows jsonb;total integer;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Active platform administrator required';end if;
 if coalesce(p_state,'') not in('','pending','reviewing','approved','rejected','completed','cancelled')
 or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Unsupported request filter';end if;
 select count(*) into total from public.health_privacy_requests where coalesce(p_state,'')='' or state=p_state;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',p.id,'reference',p.reference,'owner_id',p.owner_id,
  'kind',p.request_kind,'details',p.details,'state',p.state,'created_at',p.created_at,
  'updated_at',p.updated_at,'decision_note',p.decision_note,'completed_at',p.completed_at)
  order by p.created_at desc),'[]'::jsonb) into rows
 from (select * from public.health_privacy_requests
 where coalesce(p_state,'')='' or state=p_state
 order by created_at desc,id desc limit 20 offset p_offset) p;
 return jsonb_build_object('total',total,'requests',rows,'page_size',20,'offset',p_offset);
end $body$;

-- Preserve the exact existing validation, senior-role and audit behavior for admin_decide_health_privacy_request.
create or replace function public.admin_decide_health_privacy_request(
 p_request uuid,p_decision text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=(select auth.uid());original public.health_privacy_requests%rowtype;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if actor is null or not health_private.is_health_admin() then raise exception 'Administrator required';end if;
 if p_decision not in('reviewing','approved','rejected','completed')
 or char_length(btrim(coalesce(p_reason,''))) not between 15 and 2000
 then raise exception 'Documented privacy review required';end if;
 select * into original from public.health_privacy_requests where id=p_request for update;
 if not found or original.owner_id=actor then raise exception 'Independent request reviewer required';end if;
 if not ((original.state='pending' and p_decision in('reviewing','rejected'))
  or (original.state='reviewing' and p_decision in('approved','rejected'))
  or (original.state='approved' and p_decision='completed'))
 then raise exception 'Unsupported privacy request transition';end if;
 -- A completed record documents processing, not data deletion.
 -- For deletion requests this workflow cannot itself mark processing complete:
 -- external retention and identity review are mandatory.
 if p_decision='completed' and original.request_kind='account_deletion' then
 raise exception 'Account deletion completion requires independent retention execution process';end if;
 update public.health_privacy_requests
 set state=p_decision,updated_at=now(),
 decided_by=case when p_decision='reviewing' then null else actor end,
 decided_at=case when p_decision='reviewing' then null else now() end,
 decision_note=btrim(p_reason),
 completed_at=case when p_decision='completed' then now() else null end
 where id=p_request;
 insert into health_private.health_privacy_audit(request_id,actor_id,action,previous_state,next_state)
 values(p_request,actor,p_decision,original.state,p_decision);
 return true;
end $body$;

-- Preserve the exact existing validation, senior-role and audit behavior for admin_review_pricing_entry.
create or replace function public.admin_review_pricing_entry(
 p_entry_id uuid,
 p_approve boolean default true
) returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare changed integer;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Active platform administrator required' using errcode='42501';
 end if;
 if p_entry_id is null or p_approve is null then
  raise exception 'Pricing entry and review decision are required' using errcode='22023';
 end if;
 update public.pricing_entries
 set reviewed_at=case when p_approve then now() else null end
 where id=p_entry_id and (not p_approve or is_active);
 get diagnostics changed=row_count;
 if changed<>1 then
  raise exception 'Pricing entry not found or cannot be approved' using errcode='P0002';
 end if;
 return true;
end;
$$;

-- Preserve the exact existing validation, senior-role and audit behavior for admin_moderate_pricing_report.
create or replace function public.admin_moderate_pricing_report(
 p_report_id uuid,
 p_status text
) returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare changed integer;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if auth.uid() is null or not health_private.is_health_admin() then
  raise exception 'Active platform administrator required' using errcode='42501';
 end if;
 if p_report_id is null or p_status not in ('reviewed','resolved') then
  raise exception 'Unsupported pricing report moderation action' using errcode='22023';
 end if;
 update public.pricing_reports
 set status=p_status
 where id=p_report_id and status<>'resolved';
 get diagnostics changed=row_count;
 if changed<>1 then
  raise exception 'Pricing report not found or already resolved' using errcode='P0002';
 end if;
 return true;
end;
$$;


-- Preserve existing owner/customer read access, while requiring genuine AAL2
-- for the separate administrator branch of each sensitive RLS policy.
drop policy if exists health_enforcement_admin_read on public.health_account_enforcements;
create policy health_enforcement_admin_read on public.health_account_enforcements
 for select to authenticated
 using ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2');

drop policy if exists health_enforcement_audit_admin_read on public.health_account_enforcement_audit;
create policy health_enforcement_audit_admin_read on public.health_account_enforcement_audit
 for select to authenticated
 using ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2');

drop policy if exists health_privacy_admin_read on public.health_privacy_requests;
create policy health_privacy_admin_read on public.health_privacy_requests
 for select to authenticated
 using ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2');

drop policy if exists pricing_private_admin on public.pricing_private_reviews;
create policy pricing_private_admin on public.pricing_private_reviews
 for all to authenticated
 using ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2')
 with check ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2');

drop policy if exists pricing_audit_admin on public.pricing_audit;
create policy pricing_audit_admin on public.pricing_audit
 for select to authenticated
 using ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2');

drop policy if exists price_reports_customer_read on public.pricing_reports;
create policy price_reports_customer_read on public.pricing_reports
 for select to authenticated
 using (reporter=(select auth.uid()) or
  ((select health_private.is_health_admin()) and (select auth.jwt()->>'aal')='aal2'));
