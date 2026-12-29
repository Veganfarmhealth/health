-- Feature 16: server-computed queue position for an authenticated appointment owner.
-- Position counts ONLY currently waiting tokens on this clinic's IST day.
-- It is not a wait-time estimate or confirmation of clinical availability.
create function public.my_clinic_queue_positions()
returns table(queue_id uuid,waiting_position integer)
language plpgsql stable security definer set search_path='' as $body$
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 then raise exception 'Active authenticated animal-owner session required'; end if;
 return query
 select q.id,
  case when q.status='waiting'
    and q.queue_date=(now() at time zone 'Asia/Kolkata')::date
   then 1+(select count(*)::integer from public.clinic_queue_entries preceding
     where preceding.clinic_id=q.clinic_id
      and preceding.queue_date=q.queue_date
      and preceding.status='waiting'
      and (
        (preceding.emergency_priority is true and q.emergency_priority is false)
        or (preceding.emergency_priority=q.emergency_priority
            and preceding.token_number<q.token_number)
      ))
   else null::integer end as waiting_position
 from public.clinic_queue_entries q
 join public.appointment_requests a on a.id=q.appointment_id
 where a.user_id=(select auth.uid())
 order by q.created_at desc
 limit 40;
end $body$;
revoke all on function public.my_clinic_queue_positions() from public,anon;
grant execute on function public.my_clinic_queue_positions() to authenticated;
comment on function public.my_clinic_queue_positions() is
 'Owner-only position among waiting queue tokens, emergency priority first. No patient information, no ETA or cross-clinic list.';
