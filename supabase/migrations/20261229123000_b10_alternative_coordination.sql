-- B10 stage 2: verified city directory and human-mediated alternative coordination.
create function public.vfh_rescue_directory(p_city text)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not health_private.health_account_usable() or length(btrim(coalesce(p_city,''))) not between 2 and 100 then '[]'::jsonb else
 coalesce((select jsonb_agg(to_jsonb(d)) from (
 select p.id,p.name,p.category,p.city,p.state,
 case when a.expires_at>now() then a.availability else 'unconfirmed' end as availability,
 case when a.expires_at>now() then a.expires_at else null end as expires_at
 from public.healthcare_network_providers p left join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.approved and p.published and p.active and p.reviewed_by is not null and p.verified_at is not null
 and lower(btrim(p.city))=lower(btrim(p_city))
 and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor','rescue_organization','animal_shelter')
 order by p.name limit 100)d),'[]'::jsonb) end;
$$;
revoke all on function public.vfh_rescue_directory(text) from public,anon;
grant execute on function public.vfh_rescue_directory(text) to authenticated;

alter table public.vfh_rescue_emergency_events drop constraint vfh_rescue_emergency_events_event_kind_check;
alter table public.vfh_rescue_emergency_events add constraint vfh_rescue_emergency_events_event_kind_check
 check(event_kind in ('requested','assigned','accepted','declined','resolved','cancelled','reassigned','escalated'));
alter table public.vfh_rescue_emergency_events add column previous_provider_id uuid references public.healthcare_network_providers(id),
 add column next_provider_id uuid references public.healthcare_network_providers(id);
create function public.vfh_admin_reassign_rescue(p_emergency uuid,p_provider uuid,p_evidence text)
returns boolean language plpgsql security definer set search_path='' as $$
declare e public.vfh_rescue_emergency_requests%rowtype;
begin
 if not health_private.is_health_admin() or length(btrim(coalesce(p_evidence,''))) not between 12 and 500 then raise exception 'Administrator and documented reason required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found or e.state not in ('assigned','declined') or p_provider is null or p_provider=e.provider_id then raise exception 'Only unaccepted or declined cases can change provider';end if;
 perform 1 from public.rescue_animal_registry r where r.id=e.rescue_id and coalesce(r.owner_user_id,r.registered_by)=e.coordinator_id for update;
 if not found then raise exception 'Current rescue coordinator required';end if;
 if not exists(select 1 from public.healthcare_network_providers p join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.id=p_provider and p.approved and p.published and p.active and p.reviewed_by is not null and p.verified_at is not null
 and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor','rescue_organization','animal_shelter')
 and a.availability='available' and a.expires_at>now()) then raise exception 'Verified available alternative required';end if;
 update public.vfh_rescue_emergency_requests set provider_id=p_provider,state='assigned',assigned_at=now(),closed_at=null,updated_at=now(),last_actor=auth.uid() where id=e.id;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation,previous_provider_id,next_provider_id)
 values(e.id,auth.uid(),'reassigned',btrim(p_evidence),e.provider_id,p_provider);
 return true;
end $$;
revoke all on function public.vfh_admin_reassign_rescue(uuid,uuid,text) from public,anon;
grant execute on function public.vfh_admin_reassign_rescue(uuid,uuid,text) to authenticated;
create function public.vfh_escalate_rescue(p_emergency uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare e public.vfh_rescue_emergency_requests%rowtype;
begin
 if not health_private.health_account_usable() or length(btrim(coalesce(p_reason,''))) not between 12 and 500 then raise exception 'Active account and reason required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found or e.state not in ('requested','assigned','accepted') then raise exception 'Active case required';end if;
 if not health_private.is_health_admin() and not exists(select 1 from public.rescue_animal_registry r where r.id=e.rescue_id and coalesce(r.owner_user_id,r.registered_by)=auth.uid() and e.coordinator_id=auth.uid()) then raise exception 'Case access denied';end if;
 if exists(select 1 from public.vfh_rescue_emergency_events v where v.emergency_id=e.id and v.event_kind='escalated' and v.occurred_at>now()-interval '5 minutes') then raise exception 'Escalation already recorded recently';end if;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation) values(e.id,auth.uid(),'escalated',btrim(p_reason));
 update public.vfh_rescue_emergency_requests set updated_at=now(),last_actor=auth.uid() where id=e.id;
 return true;
end $$;
revoke all on function public.vfh_escalate_rescue(uuid,text) from public,anon;
grant execute on function public.vfh_escalate_rescue(uuid,text) to authenticated;
