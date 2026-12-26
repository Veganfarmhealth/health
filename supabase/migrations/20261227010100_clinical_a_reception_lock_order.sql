create or replace function public.reception_check_in_qr(p_clinic_id uuid,p_qr_payload text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 token text;
 rec public.reception_qr_tokens%rowtype;
 ok boolean;
 appointment uuid;
begin
 if not health_private.health_account_usable() or p_clinic_id is null then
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
 -- Match issuance lock order: appointment first, token second.
 select appointment_id into appointment from public.reception_qr_tokens
 where token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')) and clinic_id=p_clinic_id;
 if not found then return false; end if;
 perform 1 from public.appointment_requests where id=appointment and clinic_id=p_clinic_id for update;
 if not found then return false; end if;
 select * into rec from public.reception_qr_tokens
 where token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8'))
   and clinic_id=p_clinic_id for update;
 if not found or rec.expires_at<=now() or rec.used_at is not null then return false;end if;
 if exists(select 1 from public.reception_checkins where appointment_id=appointment) then return false; end if;
 ok=public.reception_check_in(rec.appointment_id,p_clinic_id);
 if ok is distinct from true then return false;end if;
 update public.reception_qr_tokens set used_at=now()
 where appointment_id=rec.appointment_id and used_at is null;
 return true;
end $$;
revoke all on function public.reception_check_in_qr(uuid,text) from public,anon;
grant execute on function public.reception_check_in_qr(uuid,text) to authenticated;
