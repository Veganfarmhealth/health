-- Feature 11 Stage 1B: short-lived, opaque appointment arrival QR tokens.
-- Draft-branch only. Never include animal, patient, clinic or appointment details in QR payload.
-- Token secrets never appear in a public table or client-accessible SELECT.
create table public.reception_qr_tokens (
 appointment_id uuid primary key references public.appointment_requests(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 token_hash bytea not null unique,
 issued_by uuid not null references auth.users(id),
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null,
 used_at timestamptz,
 constraint reception_qr_expiry_after_issue check (expires_at > issued_at)
);
create index reception_qr_clinic_expiry on public.reception_qr_tokens(clinic_id,expires_at);
alter table public.reception_qr_tokens enable row level security;
revoke all on public.reception_qr_tokens from public,anon,authenticated;
-- No customer or staff table-read policies: QR verification is RPC-only.

create function public.issue_reception_qr(p_appointment_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
 a public.appointment_requests%rowtype;
 token text;
begin
 if auth.uid() is null or p_appointment_id is null then
  raise exception 'Signed-in appointment owner required';
 end if;
 select * into a from public.appointment_requests where id=p_appointment_id for update;
 if not found or a.user_id is distinct from auth.uid() then
  raise exception 'Appointment not owned by current account';
 end if;
 if a.status <> 'confirmed' or a.requested_at > now()+interval '6 hours'
    or a.requested_at < now()-interval '24 hours' then
  raise exception 'A confirmed near-term appointment is required';
 end if;
 if exists(select 1 from public.reception_checkins where appointment_id=a.id) then
  raise exception 'Appointment already checked in';
 end if;
 token=pg_catalog.encode(extensions.gen_random_bytes(24),'hex');
 insert into public.reception_qr_tokens(appointment_id,clinic_id,token_hash,issued_by,expires_at)
 values(a.id,a.clinic_id,pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),auth.uid(),now()+interval '10 minutes')
 on conflict(appointment_id) do update
 set token_hash=excluded.token_hash,issued_by=excluded.issued_by,issued_at=now(),expires_at=excluded.expires_at,used_at=null;
 return 'vfh-reception:v1:'||token;
end $$;
revoke all on function public.issue_reception_qr(uuid) from public,anon;
grant execute on function public.issue_reception_qr(uuid) to authenticated;

create function public.reception_check_in_qr(p_clinic_id uuid,p_qr_payload text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 token text;
 rec public.reception_qr_tokens%rowtype;
 ok boolean;
begin
 if auth.uid() is null or p_clinic_id is null then
  raise exception 'Authenticated reception staff required';
 end if;
 if not health_private.can_operate(p_clinic_id,'appointment') then
  raise exception 'Clinic reception permission required';
 end if;
 if p_qr_payload is null or length(p_qr_payload) <> 65
    or left(p_qr_payload,17) <> 'vfh-reception:v1:'
    or substring(p_qr_payload from 18) !~ '^[0-9a-f]{48}$' then
  return false;
 end if;
 token=substring(p_qr_payload from 18);
 select * into rec from public.reception_qr_tokens
 where token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8'))
   and clinic_id=p_clinic_id for update;
 if not found or rec.expires_at<=now() or rec.used_at is not null then return false;end if;
 ok=public.reception_check_in(rec.appointment_id,p_clinic_id);
 if ok is distinct from true then return false;end if;
 update public.reception_qr_tokens set used_at=now()
 where appointment_id=rec.appointment_id and used_at is null;
 return true;
end $$;
revoke all on function public.reception_check_in_qr(uuid,text) from public,anon;
grant execute on function public.reception_check_in_qr(uuid,text) to authenticated;
