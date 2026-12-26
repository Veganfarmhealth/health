-- Phase 12 Feature 13: narrow, owner-invited caregiver access to individual attachments.
-- This does NOT create animal ownership, professional status or clinical-care consent.
-- No public bucket access, signed URLs, document metadata RLS expansion or service key in browser.
create table public.medical_caregiver_grants (
 id uuid primary key default extensions.gen_random_uuid(),
 document_id uuid not null references public.animal_medical_documents(id) on delete cascade,
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 caregiver_user_id uuid references auth.users(id) on delete cascade,
 invitation_token uuid not null unique default extensions.gen_random_uuid(),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 revoked_at timestamptz,
 check(expires_at > created_at and expires_at <= created_at + interval '48 hours'),
 check((caregiver_user_id is null and accepted_at is null) or
       (caregiver_user_id is not null and accepted_at is not null)),
 check(owner_user_id is distinct from caregiver_user_id)
);
create index medical_caregiver_grants_owner_idx on public.medical_caregiver_grants(owner_user_id,created_at desc);
create index medical_caregiver_grants_caregiver_idx on public.medical_caregiver_grants(caregiver_user_id,expires_at)
 where revoked_at is null and caregiver_user_id is not null;
alter table public.medical_caregiver_grants enable row level security;
revoke all on public.medical_caregiver_grants from public,anon,authenticated;
-- An invitation token must never appear in an ordinary owner/caregiver SELECT.
-- Owner sees only a safe subset; accepted caregiver uses mediated RPCs.
grant select(id,document_id,owner_user_id,caregiver_user_id,created_at,expires_at,accepted_at,revoked_at)
 on public.medical_caregiver_grants to authenticated;
create policy medical_caregiver_owner_grant_read on public.medical_caregiver_grants for select to authenticated
 using(owner_user_id=(select auth.uid()) and exists (
 select 1 from public.animal_medical_documents d
 join public.customer_animals a on a.id=d.animal_id
 where d.id=document_id and d.user_id=(select auth.uid()) and a.user_id=(select auth.uid())
 ));

create table public.medical_caregiver_access_audit (
 id bigint generated always as identity primary key,
 grant_id uuid not null references public.medical_caregiver_grants(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('invited','accepted','revoked','access_requested')),
 occurred_at timestamptz not null default now()
);
alter table public.medical_caregiver_access_audit enable row level security;
revoke all on public.medical_caregiver_access_audit from public,anon,authenticated;
grant select on public.medical_caregiver_access_audit to authenticated;
create policy medical_caregiver_owner_audit_read on public.medical_caregiver_access_audit
 for select to authenticated using(exists(
 select 1 from public.medical_caregiver_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 join public.customer_animals a on a.id=d.animal_id
 where g.id=grant_id and g.owner_user_id=(select auth.uid()) and d.user_id=(select auth.uid())
 and a.user_id=(select auth.uid())
 ));

-- Issue an unguessable, single-use invitation for one document and a maximum of 48h.
-- Only the actual current owner can issue it; no recipient identity is inferred by email.
create function public.medical_invite_caregiver(p_document uuid,p_hours integer,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); invitation uuid; new_id uuid;
begin
 if actor is null or p_confirm is distinct from true or p_hours is null or p_hours not between 1 and 48
 then raise exception 'Explicit signed-in owner invitation for 1-48 hours required';end if;
 perform 1 from public.animal_medical_documents d
 join public.customer_animals a on a.id=d.animal_id
 where d.id=p_document and d.user_id=actor and a.user_id=actor;
 if not found then raise exception 'Current animal owner must authorize this attachment';end if;
 invitation:=extensions.gen_random_uuid();
 insert into public.medical_caregiver_grants(document_id,owner_user_id,invitation_token,expires_at)
 values(p_document,actor,invitation,now()+make_interval(hours=>p_hours)) returning id into new_id;
 insert into public.medical_caregiver_access_audit(grant_id,actor_id,action)
 values(new_id,actor,'invited');
 return invitation;
end $$;
-- The token is consumed exactly once by the intended person who receives it privately.
create function public.medical_accept_caregiver_invite(p_token uuid,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); record_id uuid; owner_id uuid;
begin
 if actor is null or p_confirm is distinct from true or p_token is null
 then raise exception 'Signed-in caregiver must explicitly accept private invitation';end if;
 select g.id,g.owner_user_id into record_id,owner_id
 from public.medical_caregiver_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 join public.customer_animals a on a.id=d.animal_id
 where g.invitation_token=p_token and g.caregiver_user_id is null
 and g.revoked_at is null and g.expires_at>now()
 and d.user_id=g.owner_user_id and a.user_id=g.owner_user_id
 for update of g;
 if record_id is null or owner_id=actor then raise exception 'Invitation unavailable or expired';end if;
 update public.medical_caregiver_grants
 set caregiver_user_id=actor,accepted_at=now(),invitation_token=extensions.gen_random_uuid()
 where id=record_id;
 insert into public.medical_caregiver_access_audit(grant_id,actor_id,action)
 values(record_id,actor,'accepted');
 return record_id;
end $$;
-- Owner may revoke at any time; accepted caregiver may also leave voluntarily.
create function public.medical_revoke_caregiver(p_grant uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_grant is null then raise exception 'Authentication required';end if;
 update public.medical_caregiver_grants g set revoked_at=now(),invitation_token=extensions.gen_random_uuid()
 where g.id=p_grant and g.revoked_at is null
 and (
   (g.owner_user_id=actor and exists(
    select 1 from public.animal_medical_documents d join public.customer_animals a on a.id=d.animal_id
    where d.id=g.document_id and d.user_id=actor and a.user_id=actor))
   or g.caregiver_user_id=actor
 );
 if not found then raise exception 'Current owner or invited caregiver access required';end if;
 insert into public.medical_caregiver_access_audit(grant_id,actor_id,action)
 values(p_grant,actor,'revoked');
 return true;
end $$;
-- Narrowest possible Storage access: one exact accepted document, current owner,
-- active grant and a currently authenticated caregiver; never any upload/write/delete.
create function public.medical_caregiver_can_access_path(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
 select 1 from public.medical_caregiver_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 join public.customer_animals a on a.id=d.animal_id
 where d.storage_path=p_path and d.user_id=g.owner_user_id and a.user_id=g.owner_user_id
 and g.caregiver_user_id=auth.uid() and g.accepted_at is not null
 and g.revoked_at is null and g.expires_at>now()
 );
$$;
create policy vfh_medical_accepted_caregiver_select on storage.objects for select to authenticated
 using(bucket_id='vfh-medical-private' and public.medical_caregiver_can_access_path(name));
-- Safe inbox: no owner contact information, animal notes, document UUID paths or token.
create function public.medical_caregiver_inbox()
returns table(grant_id uuid,animal_label text,document_label text,document_kind text,
 expires_at timestamptz)
language sql stable security definer set search_path='' as $$
 select g.id,a.name,d.display_name,d.document_kind,g.expires_at
 from public.medical_caregiver_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 join public.customer_animals a on a.id=d.animal_id
 where g.caregiver_user_id=auth.uid() and g.accepted_at is not null
 and g.revoked_at is null and g.expires_at>now()
 and g.owner_user_id=d.user_id and a.user_id=d.user_id
 order by g.created_at desc limit 100;
$$;
-- A mediated path lookup is audit logged. Direct Storage byte downloads are not logged.
create function public.medical_request_caregiver_attachment(p_grant uuid)
returns text language plpgsql security definer set search_path='' as $$
declare file_path text;
begin
 if auth.uid() is null or p_grant is null then raise exception 'Authentication required';end if;
 select d.storage_path into file_path
 from public.medical_caregiver_grants g
 join public.animal_medical_documents d on d.id=g.document_id
 where g.id=p_grant and g.caregiver_user_id=auth.uid()
 and g.accepted_at is not null and g.revoked_at is null and g.expires_at>now()
 and public.medical_caregiver_can_access_path(d.storage_path);
 if file_path is null then raise exception 'No active owner-authorized caregiver attachment';end if;
 insert into public.medical_caregiver_access_audit(grant_id,actor_id,action)
 values(p_grant,auth.uid(),'access_requested');
 return file_path;
end $$;
revoke all on function public.medical_invite_caregiver(uuid,integer,boolean) from public,anon;
revoke all on function public.medical_accept_caregiver_invite(uuid,boolean) from public,anon;
revoke all on function public.medical_revoke_caregiver(uuid) from public,anon;
revoke all on function public.medical_caregiver_can_access_path(text) from public,anon;
revoke all on function public.medical_caregiver_inbox() from public,anon;
revoke all on function public.medical_request_caregiver_attachment(uuid) from public,anon;
grant execute on function public.medical_invite_caregiver(uuid,integer,boolean) to authenticated;
grant execute on function public.medical_accept_caregiver_invite(uuid,boolean) to authenticated;
grant execute on function public.medical_revoke_caregiver(uuid) to authenticated;
grant execute on function public.medical_caregiver_can_access_path(text) to authenticated;
grant execute on function public.medical_caregiver_inbox() to authenticated;
grant execute on function public.medical_request_caregiver_attachment(uuid) to authenticated;
comment on table public.medical_caregiver_grants is
 'Owner-only single-document 48-hour caregiver delegation with one-use private invitation; no ownership, clinical-care or wider file permissions. Revocation blocks future reads, not previously downloaded bytes.';
