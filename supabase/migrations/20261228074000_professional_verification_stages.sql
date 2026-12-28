-- B-09 independent professional verification stages.
-- Application approval is NOT verification or activation.
create table public.professional_verification_stages (
 application_id uuid not null references public.professional_onboarding_applications(id) on delete restrict,
 stage text not null check(stage in ('identity','registration','qualifications','clinic')),
 state text not null default 'under_review' check(state in ('under_review','needs_evidence','verified','rejected')),
 reviewed_by uuid not null references auth.users(id) on delete restrict,
 reviewed_at timestamptz not null default now(),
 evidence_reference text,
 private_reason text not null check(char_length(btrim(private_reason)) between 15 and 2000),
 primary key(application_id,stage),
 constraint evidence_required_when_verified check (
  state<>'verified' or (evidence_reference is not null
    and char_length(btrim(evidence_reference)) between 20 and 240))
);
alter table public.professional_verification_stages enable row level security;
revoke all on public.professional_verification_stages from public,anon,authenticated;

create table health_private.professional_verification_audit (
 id bigint generated always as identity primary key,
 application_id uuid not null references public.professional_onboarding_applications(id) on delete restrict,
 stage text not null check(stage in ('identity','registration','qualifications','clinic')),
 previous_state text,
 next_state text not null,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 evidence_reference text,
 private_reason text not null,
 recorded_at timestamptz not null default now()
);
create index professional_verification_audit_order on health_private.professional_verification_audit(application_id,recorded_at desc);
alter table health_private.professional_verification_audit enable row level security;
revoke all on health_private.professional_verification_audit from public,anon,authenticated;

create function public.record_professional_verification_stage(
 p_application uuid,p_stage text,p_state text,p_evidence text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare a public.professional_onboarding_applications%rowtype; prior text;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Active administrator required';end if;
 if p_stage not in('identity','registration','qualifications','clinic')
 or p_state not in('under_review','needs_evidence','verified','rejected')
 or char_length(btrim(coalesce(p_reason,''))) not between 15 and 2000
 or (p_state='verified' and char_length(btrim(coalesce(p_evidence,''))) not between 20 and 240)
 then raise exception 'Evidence-backed independent review required';end if;
 select * into a from public.professional_onboarding_applications
 where id=p_application for update;
 if not found or a.applicant_id=(select auth.uid())
 then raise exception 'Independent applicant review required';end if;
 if a.status='rejected' then raise exception 'Rejected application cannot be verified';end if;
 if p_state='verified' and p_stage='registration' and exists(
  select 1 from health_private.professional_identity_review_cases c
  where c.application_id=a.id and c.status<>'not_duplicate')
 then raise exception 'Conflicting registration requires senior clearance';end if;
 if p_state='verified' and p_stage='clinic' and not exists(
  select 1 from public.clinics c
  where c.verification_status='approved' and c.active and c.published
   and c.identity_checked_at is not null and c.registration_checked_at is not null
   and c.qualifications_checked_at is not null and c.clinic_checked_at is not null
   and lower(btrim(c.name))=lower(btrim(a.clinic_name))
   and lower(btrim(c.city))=lower(btrim(a.city))
   and lower(btrim(c.state))=lower(btrim(a.state))
   and c.pin_code=a.pin_code
   and lower(btrim(c.registration_number))=lower(btrim(a.registration_number))
   and lower(btrim(c.registration_authority))=lower(btrim(a.registration_authority))
 ) then raise exception 'Independent matching verified clinic required';end if;
 select s.state into prior from public.professional_verification_stages s
 where s.application_id=p_application and s.stage=p_stage for update;
 if prior is not distinct from p_state and prior is not null
 then raise exception 'Verification stage unchanged';end if;
 insert into public.professional_verification_stages
 (application_id,stage,state,reviewed_by,reviewed_at,evidence_reference,private_reason)
 values(a.id,p_stage,p_state,(select auth.uid()),now(),
  nullif(btrim(coalesce(p_evidence,'')),''),btrim(p_reason))
 on conflict(application_id,stage) do update
 set state=excluded.state,reviewed_by=excluded.reviewed_by,
 reviewed_at=excluded.reviewed_at,evidence_reference=excluded.evidence_reference,
 private_reason=excluded.private_reason;
 insert into health_private.professional_verification_audit
 (application_id,stage,previous_state,next_state,reviewer_id,evidence_reference,private_reason)
 values(a.id,p_stage,prior,p_state,(select auth.uid()),
  nullif(btrim(coalesce(p_evidence,'')),''),btrim(p_reason));
 return true;
end $body$;
revoke all on function public.record_professional_verification_stage(uuid,text,text,text,text) from public,anon;
grant execute on function public.record_professional_verification_stage(uuid,text,text,text,text) to authenticated;

-- Applicant sees stage state only; no private reason, matching identifiers or evidence references.
create function public.my_professional_verification_stages(p_application uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result jsonb;
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 or not exists(select 1 from public.professional_onboarding_applications a
  where a.id=p_application and a.applicant_id=(select auth.uid()))
 then raise exception 'Application unavailable';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'stage',x.stage,'state',coalesce(s.state,'not_reviewed'),'reviewed_at',s.reviewed_at)
 order by x.order_number),'[]'::jsonb)
 into result
 from (values ('identity',1),('registration',2),('qualifications',3),('clinic',4))x(stage,order_number)
 left join public.professional_verification_stages s
 on s.application_id=p_application and s.stage=x.stage;
 return result;
end $body$;
revoke all on function public.my_professional_verification_stages(uuid) from public,anon;
grant execute on function public.my_professional_verification_stages(uuid) to authenticated;

create function public.admin_professional_verification_stages(p_application uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result jsonb;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Active administrator required';end if;
 if not exists(select 1 from public.professional_onboarding_applications
  where id=p_application) then raise exception 'Application not found';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'stage',x.stage,'state',coalesce(s.state,'not_reviewed'),
 'reviewed_by',s.reviewed_by,'reviewed_at',s.reviewed_at,
 'evidence_reference',s.evidence_reference,'private_reason',s.private_reason)
 order by x.order_number),'[]'::jsonb) into result
 from (values ('identity',1),('registration',2),('qualifications',3),('clinic',4)) x(stage,order_number)
 left join public.professional_verification_stages s
 on s.application_id=p_application and s.stage=x.stage;
 return result;
end $body$;
revoke all on function public.admin_professional_verification_stages(uuid) from public,anon;
grant execute on function public.admin_professional_verification_stages(uuid) to authenticated;

-- Activation stays a separate, authenticated, verified-clinic invitation:
-- no table trigger or stage decision here creates clinic membership.
comment on table public.professional_verification_stages is
 'Manual independently reviewed verification milestones; evidence references are private and not proof of automatic registrar checks. No automatic clinical access.';
