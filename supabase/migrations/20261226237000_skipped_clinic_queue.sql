-- Feature16: a called animal that did not respond can be marked skipped.
-- Skipped is NOT a cancelled consultation or clinical no-show. Clinic staff can
-- explicitly return the same token to waiting, preserving the queue audit.
-- Atomic call-next continues to select waiting tokens only.
alter table public.clinic_queue_entries
 drop constraint clinic_queue_entries_status_check;
alter table public.clinic_queue_entries
 add constraint clinic_queue_entries_status_check
 check(status in ('waiting','called','in_consultation','completed','cancelled','skipped'));
create or replace function public.transition_clinic_queue(p_queue_id uuid,p_next_status text,p_version integer)
returns integer language plpgsql security definer set search_path='' as $$
declare q public.clinic_queue_entries%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 select * into q from public.clinic_queue_entries where id=p_queue_id for update;
 if not found or not health_private.can_operate(q.clinic_id,'appointment') then
  raise exception 'Clinic queue permissions required';end if;
 if p_version is distinct from q.status_version then raise exception 'Stale queue status version';end if;
 if not ((q.status='waiting' and p_next_status in ('called','cancelled')) or
  (q.status='called' and p_next_status in ('in_consultation','waiting','cancelled','skipped')) or
  (q.status='in_consultation' and p_next_status in ('completed','cancelled')) or
  (q.status='skipped' and p_next_status='waiting')) then
  raise exception 'Invalid queue transition';end if;
 update public.clinic_queue_entries set status=p_next_status,status_version=status_version+1,
 updated_at=now(),called_at=case when p_next_status='called' then now() else called_at end,
 completed_at=case when p_next_status='completed' then now() else completed_at end
 where id=q.id;
 insert into public.clinic_queue_audit(queue_id,actor_id,action,previous_status,next_status)
 values(q.id,auth.uid(),'transitioned',q.status,p_next_status);
 return q.status_version+1;
end $$;
