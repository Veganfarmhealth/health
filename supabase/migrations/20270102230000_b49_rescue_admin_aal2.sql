-- B-49: extend genuine server-side AAL2 to sensitive emergency coordination administration.
-- Existing customer/rescuer emergency request paths and verified provider workflow remain unchanged.
create or replace function public.vfh_admin_set_rescue_availability(
 p_provider uuid,p_state text,p_minutes integer,p_note text)
returns boolean language plpgsql security definer set search_path='' as $body$
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'AAL2 administrator session required' using errcode='42501';end if;
 if not health_private.is_health_admin() then raise exception 'Current verified administrator required';end if;
 if p_state not in ('available','busy','offline') or p_minutes is null
  or p_minutes not between 5 and 60
  or char_length(btrim(coalesce(p_note,''))) not between 12 and 400 then
  raise exception 'Documented provider status and 5-60 minute freshness required';end if;
 if not exists(select 1 from public.healthcare_network_providers p where p.id=p_provider
  and p.approved and p.published and p.active and p.reviewed_by is not null
  and p.verified_at is not null
  and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor',
    'rescue_organization','animal_shelter')) then
  raise exception 'Independently verified active rescue provider required';end if;
 insert into public.vfh_rescue_provider_availability
 (provider_id,availability,observed_at,expires_at,verified_by,note)
 values(p_provider,p_state,now(),now()+make_interval(mins=>p_minutes),(select auth.uid()),btrim(p_note))
 on conflict(provider_id) do update set
 availability=excluded.availability,observed_at=excluded.observed_at,
 expires_at=excluded.expires_at,verified_by=excluded.verified_by,note=excluded.note;
 return true;
end $body$;

create or replace function public.vfh_admin_advance_rescue_emergency(
 p_emergency uuid,p_next_state text,p_provider uuid,p_evidence text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare e public.vfh_rescue_emergency_requests%rowtype;r public.rescue_animal_registry%rowtype;
target uuid;
begin
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'AAL2 administrator session required' using errcode='42501';end if;
 if not health_private.is_health_admin() then raise exception 'Administrator required';end if;
 if char_length(btrim(coalesce(p_evidence,''))) not between 12 and 500 then
  raise exception 'Human-confirmed coordination evidence required';end if;
 select * into e from public.vfh_rescue_emergency_requests where id=p_emergency for update;
 if not found then raise exception 'Emergency coordination request not found';end if;
 select * into r from public.rescue_animal_registry where id=e.rescue_id;
 if e.coordinator_id is distinct from coalesce(r.owner_user_id,r.registered_by) then
  raise exception 'Rescue coordinator changed; close stale request before further action';end if;
 if not ((e.state='requested' and p_next_state='assigned')
 or (e.state='assigned' and p_next_state in ('accepted','declined'))
 or (e.state='accepted' and p_next_state='resolved')) then
  raise exception 'Invalid emergency coordination transition';end if;
 target:=coalesce(p_provider,e.provider_id);
 if e.state='requested' and (p_provider is null or not exists(
 select 1 from public.healthcare_network_providers p
 join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.id=p_provider and p.approved and p.published and p.active
 and p.reviewed_by is not null and p.verified_at is not null
 and p.category in ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor',
  'rescue_organization','animal_shelter')
 and a.availability='available' and a.expires_at>now()))
 then raise exception 'Current independently verified available provider required';end if;
 if e.state<>'requested' and p_provider is not null and p_provider is distinct from e.provider_id then
  raise exception 'Provider substitution requires separate audited reassignment';end if;
 if not exists(select 1 from public.healthcare_network_providers p
 where p.id=target and p.approved and p.published and p.active
 and p.reviewed_by is not null and p.verified_at is not null)
 then raise exception 'Assigned provider verification revoked';end if;
 update public.vfh_rescue_emergency_requests set
  state=p_next_state,provider_id=target,last_actor=(select auth.uid()),updated_at=now(),
  assigned_at=case when p_next_state='assigned' then now() else assigned_at end,
  closed_at=case when p_next_state in ('declined','resolved') then now() else null end
 where id=e.id;
 insert into public.vfh_rescue_emergency_events(emergency_id,actor_id,event_kind,explanation)
 values(e.id,(select auth.uid()),p_next_state,btrim(p_evidence));
 return true;
end $body$;

create or replace function public.vfh_admin_rescue_coordination_queue()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when coalesce(auth.jwt()->>'aal','') <> 'aal2' or not health_private.is_health_admin() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'id',e.id,'rescue_id',e.rescue_id,'urgency',e.urgency,
  'situation',e.situation,'pickup_area',e.pickup_area,'state',e.state,
  'provider_id',e.provider_id,'created_at',e.created_at,'updated_at',e.updated_at)
 order by e.created_at desc)
 from (select * from public.vfh_rescue_emergency_requests
 order by created_at desc limit 100)e),'[]'::jsonb) end;
$body$;

create or replace function public.vfh_admin_rescue_provider_board()
returns jsonb language sql stable security definer set search_path='' as $body$
 select case when coalesce(auth.jwt()->>'aal','') <> 'aal2' or not health_private.is_health_admin() then '[]'::jsonb else
 coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'id',p.id,'name',p.name,'category',p.category,'city',p.city,
 'availability',case when a.expires_at>now() then a.availability else 'unconfirmed' end,
 'expires_at',a.expires_at)
 order by p.name)
 from public.healthcare_network_providers p
 left join public.vfh_rescue_provider_availability a on a.provider_id=p.id
 where p.approved and p.published and p.active and p.reviewed_by is not null
 and p.verified_at is not null and p.category in
 ('animal_ambulance','animal_transport','veterinary_hospital','veterinary_doctor','rescue_organization','animal_shelter')
 limit 100),'[]'::jsonb) end;
$body$;

comment on function public.vfh_admin_set_rescue_availability(uuid,text,integer,text) is 'Requires current verified administrator and genuine GoTrue AAL2; all prior provider verification, freshness and evidence checks retained.';
comment on function public.vfh_admin_advance_rescue_emergency(uuid,text,uuid,text) is 'Requires current verified administrator and genuine GoTrue AAL2; human evidence and verified provider checks retained.';
comment on function public.vfh_admin_rescue_coordination_queue() is 'Returns no administrator emergency data without current verified AAL2.';
comment on function public.vfh_admin_rescue_provider_board() is 'Returns no administrator provider availability data without current verified AAL2.';
