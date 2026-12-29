-- Feature 08: preserve an administrator-auditable history of discrepancy moderation.
create or replace function health_private.audit_pricing_report_status()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if tg_op='UPDATE' and new.status is distinct from old.status then
  insert into public.pricing_audit(
   clinic_id,entry_id,actor,action,before_record,after_record
  ) values(
   new.clinic_id,new.pricing_id,auth.uid(),'REPORT_STATUS_UPDATE',
   jsonb_build_object('report_id',old.id,'status',old.status),
   jsonb_build_object('report_id',new.id,'status',new.status)
  );
 end if;
 return new;
end;
$$;
revoke all on function health_private.audit_pricing_report_status() from public,anon,authenticated;
create trigger pricing_report_status_audit
after update of status on public.pricing_reports
for each row execute function health_private.audit_pricing_report_status();
