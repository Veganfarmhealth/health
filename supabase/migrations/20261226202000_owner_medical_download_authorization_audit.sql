-- Feature 13: owner-only private medical download authorization audit.
-- Records an authorized REQUEST, not proof of successful Storage-byte delivery.
-- Direct authorized Storage downloads outside this UI are not captured here:
-- complete egress auditing requires a separately reviewed Storage gateway.
create table public.medical_document_download_authorizations (
  id bigint generated always as identity primary key,
  document_id uuid not null,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null default 'owner_download_authorized'
    check (action='owner_download_authorized'),
  occurred_at timestamptz not null default now()
);
create index medical_download_auth_owner_history
  on public.medical_document_download_authorizations(owner_user_id,occurred_at desc);
alter table public.medical_document_download_authorizations enable row level security;
revoke all on public.medical_document_download_authorizations from public,anon,authenticated;
grant select on public.medical_document_download_authorizations to authenticated;
create policy medical_download_auth_owner_read
  on public.medical_document_download_authorizations for select to authenticated
  using(owner_user_id=(select auth.uid()));

create function public.authorize_owner_medical_download(p_document_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.animal_medical_documents%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Authenticated animal owner required';
  end if;

  select m.* into d
  from public.animal_medical_documents m
  join public.customer_animals a on a.id=m.animal_id
  where m.id=p_document_id and m.user_id=(select auth.uid())
    and a.user_id=(select auth.uid())
    and m.screening_status='cleared'
    and m.scanner_evidence_id is not null
    and m.screened_at is not null and m.cleared_at is not null
  limit 1;
  if not found then
    raise exception 'Owner-only scanner-cleared document required';
  end if;

  insert into public.medical_document_download_authorizations(document_id,owner_user_id)
  values(d.id,(select auth.uid()));

  return pg_catalog.jsonb_build_object(
    'storage_path',d.storage_path,'content_type',d.content_type,
    'display_name',d.display_name);
end $$;
revoke all on function public.authorize_owner_medical_download(uuid) from public,anon;
grant execute on function public.authorize_owner_medical_download(uuid) to authenticated;
