create table public.professional_notification_reads(user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,clinic_id uuid not null references public.clinics(id) on delete cascade,event_key text not null check(length(event_key) between 1 and 180),read_at timestamptz not null default now(),primary key(user_id,clinic_id,event_key));
alter table public.professional_notification_reads enable row level security;
revoke all on public.professional_notification_reads from public,anon,authenticated;
grant select,delete on public.professional_notification_reads to authenticated;
grant insert(clinic_id,event_key) on public.professional_notification_reads to authenticated;
create policy notification_read_select on public.professional_notification_reads for select to authenticated using(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create policy notification_read_insert on public.professional_notification_reads for insert to authenticated with check(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create policy notification_read_delete on public.professional_notification_reads for delete to authenticated using(user_id=(select auth.uid()) and ((select health_private.is_health_admin()) or health_private.is_assigned_team_member(clinic_id)));
create function public.professional_notification_feed(p_clinic uuid) returns table(event_key text,category text,detail text,event_at timestamptz) language sql stable security invoker set search_path='' as $$
select n.event_key,n.category,n.detail,n.event_at from (
select 'appointment:'||id::text as event_key,'Appointments'::text as category, 'Appointment event: '||event_kind||coalesce(' · '||new_status,'') as detail,occurred_at as event_at from public.appointment_events where clinic_id=p_clinic
union all select 'upcoming:'||id::text||':'||extract(epoch from requested_at)::text,'Upcoming','Upcoming appointment · '||status,requested_at from public.appointment_requests where clinic_id=p_clinic and status in ('requested','confirmed') and requested_at>=now() and requested_at<now()+interval '7 days'
union all select 'schedule:'||id::text,'Schedule','VetNow schedule changed',changed_at from public.vetnow_audit where clinic_id=p_clinic
union all select 'profile:'||id::text,'Profile','Profile proposal '||status,reviewed_at from public.professional_profile_submissions where clinic_id=p_clinic and reviewed_at is not null
union all select 'rescue:'||id::text,'Rescue','Rescue proposal '||status,reviewed_at from public.professional_rescue_submissions where clinic_id=p_clinic and reviewed_at is not null
union all select 'pricing:'||id::text||':'||extract(epoch from updated_at)::text,'Pricing',case when reviewed_at is not null then 'Treatment price reviewed' else 'Treatment price pending review or changed' end,updated_at from public.pricing_entries where clinic_id=p_clinic
) n where auth.uid() is not null and (health_private.is_health_admin() or health_private.is_assigned_team_member(p_clinic)) order by n.event_at desc limit 200
$$;
revoke all on function public.professional_notification_feed(uuid) from public,anon,authenticated;
grant execute on function public.professional_notification_feed(uuid) to authenticated;