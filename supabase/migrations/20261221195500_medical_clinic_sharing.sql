-- Phase 6 Feature 13 Stage 1B: explicit, revocable clinic-specific private medical sharing.
-- All private files remain in vfh-medical-private. No public ACL or signed URL.
create table public.medical_document_grants (
 id uuid primary key default extensions.gen_random_uuid(),
 document_id uuid not null references public.animal_medical_documents(id) on delete cascade,
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 granted_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 unique(document_id,clinic_id),
 check(expires_at>granted_at),
 check(expires_at<=granted_at+interval '7 days')
);
create index medical_grants_clinic_expiry on public.medical_document_grants(clinic_id,expires_at);
alter table public.medical_document_grants enable row level security;
revoke all on public.medical_document_grants from public,anon,authenticated;
grant select on public.medical_document_grants to authenticated;
create policy medical_grants_owner_read on public.medical_document_grants for select to authenticated
 using (owner_user_id=(select auth.uid()) and exists (
 select 1 from public.animal_medical_documents d join public.customer_animals a on a.id=d.animal_id
 where d.id=document_id and d.user_id=(select auth.uid()) and a.user_id=(select auth.uid())
 ));
create policy medical_grants_vet_read on public.medical_document_grants for select to authenticated using (
 exists(select 1 from public.vetnow_staff s where s.clinic_id=medical_document_grants.clinic_id
 and s.user_id=(select auth.uid()) and s.professional_role='veterinarian')
 and revoked_at is null and expires_at>now()
);
create table public.medical_document_access_audit (
 id bigint generated always as identity primary key,
 grant_id uuid not null references public.medical_document_grants(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('granted','revoked','renewed','access_requested')),
 occurred_at timestamptz not null default now()
);
alter table public.medical_document_access_audit enable row level security;
revoke all on public.medical_document_access_audit from public,anon,authenticated;
grant select on public.medical_document_access_audit to authenticated;
create policy medical_audit_owner_read on public.medical_document_access_audit for select to authenticated
using (exists (select 1 from public.medical_document_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 join public.customer_animals a on a.id=d.animal_id
 where g.id=grant_id and g.owner_user_id=(select auth.uid())
 and d.user_id=(select auth.uid()) and a.user_id=(select auth.uid())));
-- No client INSERT/UPDATE/DELETE privileges. Only server-authorized RPCs can change grants.
create function public.grant_medical_document(p_document_id uuid,p_clinic_id uuid,p_hours integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); grant_row uuid; was_revoked boolean;
begin
 if actor is null or p_hours not between 1 and 48 then raise exception 'Authentication and 1-48 hour consent required';end if;
 if not exists(select 1 from public.animal_medical_documents d
 join public.customer_animals a on a.id=d.animal_id
 where d.id=p_document_id and d.user_id=actor and a.user_id=actor) then
 raise exception 'Only the current animal owner can share this document';end if;
 if not exists(select 1 from public.clinics c
 where c.id=p_clinic_id and c.active and c.published and c.verification_status='approved') then
 raise exception 'Selected clinic must be approved and active';end if;
 select g.id, (g.revoked_at is not null or g.expires_at<=now()) into grant_row,was_revoked
 from public.medical_document_grants g where g.document_id=p_document_id and g.clinic_id=p_clinic_id for update;
 if grant_row is null then
  insert into public.medical_document_grants(document_id,owner_user_id,clinic_id,expires_at)
  values(p_document_id,actor,p_clinic_id,now()+make_interval(hours=>p_hours)) returning id into grant_row;
 else
  update public.medical_document_grants
  set granted_at=now(),expires_at=now()+make_interval(hours=>p_hours),revoked_at=null
  where id=grant_row and owner_user_id=actor;
  if not found then raise exception 'Not the granting owner';end if;
 end if;
 insert into public.medical_document_access_audit(grant_id,actor_id,action)
 values(grant_row,actor,case when was_revoked then 'renewed' else 'granted' end);
 return grant_row;
end $$;
create function public.revoke_medical_document_grant(p_grant_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Authentication required';end if;
 update public.medical_document_grants g set revoked_at=now()
 where g.id=p_grant_id and g.owner_user_id=actor and g.revoked_at is null
 and exists(select 1 from public.animal_medical_documents d
 join public.customer_animals a on a.id=d.animal_id where d.id=g.document_id and
 d.user_id=actor and a.user_id=actor);
 if not found then raise exception 'Grant missing or not currently authorized';end if;
 insert into public.medical_document_access_audit(grant_id,actor_id,action)values(p_grant_id,actor,'revoked');
 return true;
end $$;
-- Care-team access is strictly granted to an administrator-assigned veterinarian of the SELECTED clinic.
-- No default platform admin, receptionist, another clinic, or unverified clinic access.
create function public.medical_vet_can_access_path(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select (select auth.uid()) is not null and exists (
  select 1 from public.medical_document_grants g
  join public.animal_medical_documents d on d.id=g.document_id
  join public.customer_animals a on a.id=d.animal_id
  join public.clinics c on c.id=g.clinic_id
  join public.vetnow_staff s on s.clinic_id=g.clinic_id
  where d.storage_path=p_path and g.owner_user_id=d.user_id and a.id=d.animal_id
  and a.user_id=d.user_id and g.revoked_at is null and g.expires_at>now()
  and c.active and c.published and c.verification_status='approved'
  and s.user_id=(select auth.uid()) and s.professional_role='veterinarian'
 );
$$;
create function public.request_shared_medical_document(p_grant_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare docpath text;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select d.storage_path into docpath from public.medical_document_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 where g.id=p_grant_id and public.medical_vet_can_access_path(d.storage_path);
 if docpath is null then raise exception 'No active verified veterinary sharing authorization';end if;
 insert into public.medical_document_access_audit(grant_id,actor_id,action)
 values(p_grant_id,auth.uid(),'access_requested');
 return docpath;
end $$;
revoke all on function public.grant_medical_document(uuid,uuid,integer) from public,anon;
revoke all on function public.revoke_medical_document_grant(uuid) from public,anon;
revoke all on function public.medical_vet_can_access_path(text) from public,anon;
revoke all on function public.request_shared_medical_document(uuid) from public,anon;
grant execute on function public.grant_medical_document(uuid,uuid,integer) to authenticated;
grant execute on function public.revoke_medical_document_grant(uuid) to authenticated;
grant execute on function public.medical_vet_can_access_path(text) to authenticated;
grant execute on function public.request_shared_medical_document(uuid) to authenticated;
-- The existing owner RLS policy stays intact; a second strict SELECT policy permits a currently consented vet.
create policy vfh_medical_shared_vet_select on storage.objects for select to authenticated
using (bucket_id='vfh-medical-private' and public.medical_vet_can_access_path(name));
-- A professional does not get direct metadata access or any INSERT/UPDATE/DELETE privilege.
comment on table public.medical_document_access_audit is
'Records owner consent/revocation and mediated access requests; direct authenticated Storage downloads do NOT individually log reads. Revocation cannot retract previously downloaded bytes.';
