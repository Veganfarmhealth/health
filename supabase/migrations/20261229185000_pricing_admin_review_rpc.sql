-- Feature 08 forward-only correction: preserve column-level privacy while allowing
-- platform administrators to review prices and moderate discrepancy reports.
-- Direct Data API UPDATE remains unavailable; narrow SECURITY DEFINER RPCs enforce admin identity.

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
revoke all on function public.admin_review_pricing_entry(uuid,boolean) from public,anon;
grant execute on function public.admin_review_pricing_entry(uuid,boolean) to authenticated;
comment on function public.admin_review_pricing_entry(uuid,boolean) is
 'Narrow administrator-only review action. Keeps private pricing columns unavailable through direct table UPDATE.';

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
revoke all on function public.admin_moderate_pricing_report(uuid,text) from public,anon;
grant execute on function public.admin_moderate_pricing_report(uuid,text) to authenticated;
comment on function public.admin_moderate_pricing_report(uuid,text) is
 'Narrow administrator-only discrepancy moderation action.';

-- The legacy grant allowed UPDATE(reviewed_at), but the BEFORE trigger also sets
-- reviewed_by, a deliberately ungranted private column. Revoke the partial grant;
-- only the SECURITY DEFINER administrator RPC may change review state.
revoke update(reviewed_at) on public.pricing_entries from authenticated;

-- Route status changes through the audited administrator RPC, not direct Data API PATCH.
revoke update(status) on public.pricing_reports from authenticated;
