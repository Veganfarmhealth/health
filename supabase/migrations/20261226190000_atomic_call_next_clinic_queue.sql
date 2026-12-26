-- Feature 16: select and call the next REAL waiting clinic token atomically.
-- Date is evaluated in IST on the server. Emergency priority is assigned only
-- by an authorized staff member via the pre-existing audited RPC.
-- Never expose animal identities, patient details or estimated waiting times.
create function public.call_next_clinic_queue(p_clinic_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  next_row public.clinic_queue_entries%rowtype;
  new_version integer;
begin
  if (select auth.uid()) is null or p_clinic_id is null or
     not health_private.can_operate(p_clinic_id, 'appointment') then
    raise exception 'Authorized clinic reception required';
  end if;

  -- One transaction selects, locks and transitions the chosen row. SKIP LOCKED
  -- prevents two concurrent receptionists from calling the same token.
  select q.* into next_row
  from public.clinic_queue_entries q
  where q.clinic_id = p_clinic_id
    and q.queue_date = (now() at time zone 'Asia/Kolkata')::date
    and q.status = 'waiting'
  order by q.emergency_priority desc, q.token_number asc
  limit 1 for update skip locked;

  if not found then
    return pg_catalog.jsonb_build_object('called',false);
  end if;

  update public.clinic_queue_entries
     set status = 'called', status_version = status_version + 1,
         updated_at = now(), called_at = now()
   where id = next_row.id
   returning status_version into new_version;

  insert into public.clinic_queue_audit
    (queue_id,actor_id,action,previous_status,next_status)
  values (next_row.id,(select auth.uid()),'transitioned','waiting','called');

  return pg_catalog.jsonb_build_object(
    'called',true,'queue_id',next_row.id,'token_number',next_row.token_number,
    'emergency_priority',next_row.emergency_priority,'status_version',new_version);
end $$;

revoke all on function public.call_next_clinic_queue(uuid) from public, anon;
grant execute on function public.call_next_clinic_queue(uuid) to authenticated;
