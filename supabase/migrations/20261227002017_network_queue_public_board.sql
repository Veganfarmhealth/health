-- Feature 16: opt-in privacy-safe public waiting-room token display.
-- No patient identifiers, consultation duration, medical details or ETA.
-- Only authorized current clinic staff may enable the board; default is off.
create table public.clinic_queue_display_preferences (
 clinic_id uuid primary key references public.clinics(id) on delete cascade,
 enabled boolean not null default false,
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now()
);
alter table public.clinic_queue_display_preferences enable row level security;
revoke all on public.clinic_queue_display_preferences from public,anon,authenticated;

create function public.get_clinic_queue_display_enabled(p_clinic_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $body$
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
    or not health_private.can_operate(p_clinic_id,'appointment') then
   raise exception 'Active authorized clinic staff required';
 end if;
 return coalesce((select d.enabled from public.clinic_queue_display_preferences d
                  where d.clinic_id=p_clinic_id),false);
end $body$;
revoke all on function public.get_clinic_queue_display_enabled(uuid) from public,anon;
grant execute on function public.get_clinic_queue_display_enabled(uuid) to authenticated;

create function public.set_clinic_queue_display(p_clinic_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $body$
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
    or p_enabled is null or not health_private.can_operate(p_clinic_id,'appointment') then
   raise exception 'Active authorized clinic staff required';
 end if;
 if p_enabled and not exists(
   select 1 from public.clinics c where c.id=p_clinic_id and c.published=true
    and c.active=true and c.verification_status='approved'
 ) then raise exception 'Public board requires active verified clinic'; end if;
 insert into public.clinic_queue_display_preferences(clinic_id,enabled,updated_by,updated_at)
 values(p_clinic_id,p_enabled,(select auth.uid()),now())
 on conflict(clinic_id) do update set enabled=excluded.enabled,
 updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 return true;
end $body$;
revoke all on function public.set_clinic_queue_display(uuid,boolean) from public,anon;
grant execute on function public.set_clinic_queue_display(uuid,boolean) to authenticated;

create function public.public_clinic_queue_board(p_clinic_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare clinic_label text; called_number integer; called_stage text;
begin
 -- A banned user's still-valid JWT must not bypass enforcement through a
 -- SECURITY DEFINER public data function. Anonymous access remains public.
 if (select auth.uid()) is not null and not health_private.health_account_usable()
 then raise exception 'Restricted account'; end if;
 select c.name into clinic_label from public.clinics c
 join public.clinic_queue_display_preferences d on d.clinic_id=c.id and d.enabled=true
 where c.id=p_clinic_id and c.active=true and c.published=true
 and c.verification_status='approved';
 if not found then return pg_catalog.jsonb_build_object('enabled',false); end if;
 select q.token_number,q.status into called_number,called_stage
 from public.clinic_queue_entries q
 where q.clinic_id=p_clinic_id and q.queue_date=(now() at time zone 'Asia/Kolkata')::date
 and q.status in ('called','in_consultation') and q.called_at is not null
 order by q.called_at desc,q.token_number desc limit 1;
 return pg_catalog.jsonb_build_object('enabled',true,'clinic_name',clinic_label,
 'token_number',called_number,'stage',called_stage);
end $body$;
revoke all on function public.public_clinic_queue_board(uuid) from public;
grant execute on function public.public_clinic_queue_board(uuid) to anon,authenticated;

-- Existing private receipt lookup is a SECURITY DEFINER RPC. Explicitly deny
-- still-live banned or suspended sessions; do not rely on table RLS alone.
create or replace function public.lookup_clinic_queue_receipt(p_receipt text)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare q public.clinic_queue_entries%rowtype; token text;
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 then raise exception 'Active authenticated account required'; end if;
 if p_receipt is null or p_receipt !~ '^vfh-queue:v1:[0-9a-f]{48}$' then
 raise exception 'Invalid receipt';end if;
 token=substring(p_receipt from 14);
 select * into q from public.clinic_queue_entries
 where receipt_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8'))
 and created_at>now()-interval '2 days';
 if not found then raise exception 'Queue receipt expired or invalid';end if;
 return pg_catalog.jsonb_build_object('token_number',q.token_number,'status',q.status,
 'emergency_priority',q.emergency_priority,'queue_day',q.queue_date);
end $body$;
revoke all on function public.lookup_clinic_queue_receipt(text) from public,anon;
grant execute on function public.lookup_clinic_queue_receipt(text) to authenticated;

comment on function public.public_clinic_queue_board(uuid) is
 'Anonymous opt-in board: only the latest called token number and stage for an approved, currently active clinic. No name, animal, appointment, receipt or estimated minutes.';
