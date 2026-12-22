-- Feature 13: fail-closed quarantine for private medical documents.
-- No malware scanner or scanner clearance endpoint is installed here.
-- Old and new records remain pending unless verified by a future trusted scanner.
alter table public.animal_medical_documents
 add column screening_status text not null default 'pending'
   check(screening_status in ('pending','quarantined','cleared','rejected')),
 add column scanner_evidence_id text,
 add column screened_at timestamptz,
 add column cleared_at timestamptz;
alter table public.animal_medical_documents add constraint medical_cleared_requires_evidence
 check(screening_status <> 'cleared' or
   (scanner_evidence_id is not null and char_length(btrim(scanner_evidence_id)) between 12 and 240
    and screened_at is not null and cleared_at is not null and cleared_at>=screened_at));
-- Column-level INSERT privilege prevents a caller supplying a forged status.
revoke insert on public.animal_medical_documents from authenticated;
grant insert(user_id,animal_id,storage_path,document_kind,display_name,content_type,file_size_bytes)
 on public.animal_medical_documents to authenticated;
revoke update on public.animal_medical_documents from authenticated,anon,public;
create index medical_document_cleared_path on public.animal_medical_documents(storage_path)
 where screening_status='cleared';
create function public.vfh_medical_scanner_cleared(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
  select 1 from public.animal_medical_documents d
  join public.customer_animals a on a.id=d.animal_id
  where d.storage_path=p_path and d.screening_status='cleared'
    and d.scanner_evidence_id is not null and d.screened_at is not null
    and d.cleared_at is not null and d.user_id=a.user_id
 );
$$;
revoke all on function public.vfh_medical_scanner_cleared(text) from public,anon;
grant execute on function public.vfh_medical_scanner_cleared(text) to authenticated;
-- A pinned disposable local Storage image may not expose the newer helper.
-- Prefer the official helper when available; otherwise inspect only the server's
-- exact storage.operation GUC. A missing/unknown operation ALWAYS denies access.
-- Never infer download permission from an HTTP method, caller header, or filename.
create function public.vfh_medical_storage_operation(p_operations text[])
returns boolean language plpgsql stable security invoker set search_path='' as $body$
declare allowed boolean; operation_name text;
begin
 if to_regprocedure('storage.allow_any_operation(text[])') is not null then
  execute 'select storage.allow_any_operation($1)' into allowed using p_operations;
  return coalesce(allowed,false);
 end if;
 if to_regprocedure('storage.operation()') is not null then
  execute 'select storage.operation()' into operation_name;
 else
  operation_name:=nullif(current_setting('storage.operation',true),'');
 end if;
 -- Older Storage versions can use the full storage.object.* prefix.
 if left(coalesce(operation_name,''),8)='storage.' then
  operation_name:=substr(operation_name,9);
 end if;
 return operation_name is not null and operation_name=any(p_operations);
end $body$;
revoke all on function public.vfh_medical_storage_operation(text[]) from public,anon;
grant execute on function public.vfh_medical_storage_operation(text[]) to authenticated;

-- RESTRICTIVE SELECT applies to all existing owner/vet/caregiver permissive rules.
-- Permit ownership-scoped upload/list/removal metadata operations, but never direct
-- byte reads of pending/quarantined/rejected documents.
create policy vfh_medical_quarantine_gate on storage.objects as restrictive
 for select to authenticated using(
  bucket_id is distinct from 'vfh-medical-private'
  or public.vfh_medical_storage_operation(array['object.upload','object.list','object.list_v2','object.delete_many','object.get_authenticated_info'])
  or (public.vfh_medical_storage_operation(array['object.get_authenticated'])
      and public.vfh_medical_scanner_cleared(name))
 );
comment on column public.animal_medical_documents.screening_status is
 'Pending by default. Download requires verified scanner evidence; no public clearance RPC or automated malware scan in this stage.';
