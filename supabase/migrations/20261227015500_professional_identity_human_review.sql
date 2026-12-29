-- Directive B-05: cautious identity review for independent professional applications.
-- Exact normalized registration authority + number only. No fuzzy matching or auto bans.
create function health_private.normalize_professional_identifier(p_value text)
returns text language sql immutable set search_path='' as $body$
 select lower(btrim(pg_catalog.regexp_replace(coalesce(p_value,''),'[[:space:]]+',' ','g')))
$body$;
revoke all on function health_private.normalize_professional_identifier(text) from public,anon,authenticated;

create table health_private.professional_identity_review_cases (
 id uuid primary key default extensions.gen_random_uuid(),
 application_id uuid not null unique references public.professional_onboarding_applications(id) on delete restrict,
 matched_application_id uuid references public.professional_onboarding_applications(id) on delete restrict,
 matched_clinic_id uuid references public.clinics(id) on delete restrict,
 match_basis text not null default 'exact_registration_authority_and_number'
  check(match_basis='exact_registration_authority_and_number'),
 status text not null default 'pending' check(status in ('pending','needs_evidence','not_duplicate','confirmed_duplicate')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete restrict,
 private_reason text,
 check(num_nonnulls(matched_application_id,matched_clinic_id)=1),
 check((status='pending' and reviewed_at is null and reviewed_by is null)
       or (status<>'pending' and reviewed_at is not null and reviewed_by is not null
         and char_length(btrim(private_reason)) between 15 and 2000))
);
create index professional_identity_review_order on health_private.professional_identity_review_cases(status,created_at desc);
alter table health_private.professional_identity_review_cases enable row level security;
revoke all on health_private.professional_identity_review_cases from public,anon,authenticated;

create table health_private.professional_identity_review_audit (
 id bigint generated always as identity primary key,
 case_id uuid not null references health_private.professional_identity_review_cases(id) on delete restrict,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 previous_status text not null,
 next_status text not null,
 reason text not null check(char_length(btrim(reason)) between 15 and 2000),
 happened_at timestamptz not null default now()
);
alter table health_private.professional_identity_review_audit enable row level security;
revoke all on health_private.professional_identity_review_audit from public,anon,authenticated;

create function health_private.flag_professional_registration_reuse()
returns trigger language plpgsql security definer set search_path='' as $body$
declare matched_app uuid;matched_clinic uuid;key_number text;key_authority text;
begin
 key_number:=health_private.normalize_professional_identifier(new.registration_number);
 key_authority:=health_private.normalize_professional_identifier(new.registration_authority);
 if length(key_number)<3 or length(key_authority)<3 then return new;end if;
 select a.id into matched_app from public.professional_onboarding_applications a
 where a.id<>new.id and a.applicant_id<>new.applicant_id and
 health_private.normalize_professional_identifier(a.registration_number)=key_number and
 health_private.normalize_professional_identifier(a.registration_authority)=key_authority
 order by a.submitted_at asc,a.id asc limit 1;
 if matched_app is null then
  select c.id into matched_clinic from public.clinics c
  where c.verification_status='approved' and c.active=true
   and health_private.normalize_professional_identifier(c.registration_number)=key_number
   and health_private.normalize_professional_identifier(c.registration_authority)=key_authority
  order by c.id limit 1;
 end if;
 if matched_app is not null or matched_clinic is not null then
  insert into health_private.professional_identity_review_cases
   (application_id,matched_application_id,matched_clinic_id)
  values(new.id,matched_app,matched_clinic)
  on conflict(application_id) do nothing;
 end if;
 return new;
end $body$;
revoke all on function health_private.flag_professional_registration_reuse() from public,anon,authenticated;
create trigger professional_registration_reuse_after_submit
after insert on public.professional_onboarding_applications
for each row execute function health_private.flag_professional_registration_reuse();

-- A pending exact credential match requires human disposition before approval.
-- Registration review is not a ban; rejected applications and appeals remain possible.
create function health_private.require_professional_identity_review_clearance()
returns trigger language plpgsql security definer set search_path='' as $body$
begin
 if new.status='approved' and old.status is distinct from new.status
 and exists(select 1 from health_private.professional_identity_review_cases c
    where c.application_id=new.id and c.status<>'not_duplicate')
 then raise exception 'Independent senior identity review clearance required for repeated credential';end if;
 return new;
end $body$;
revoke all on function health_private.require_professional_identity_review_clearance() from public,anon,authenticated;
create trigger professional_identity_approval_gate
before update of status on public.professional_onboarding_applications
for each row execute function health_private.require_professional_identity_review_clearance();

create function public.admin_professional_identity_cases(p_status text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result_rows jsonb;total_count integer;
begin
 if (select auth.uid()) is null or not health_private.is_senior_account_enforcer()
 then raise exception 'Independent senior administrator permission required';end if;
 if coalesce(p_status,'') not in ('','pending','needs_evidence','not_duplicate','confirmed_duplicate')
 or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Invalid identity review filter';end if;
 select count(*) into total_count from health_private.professional_identity_review_cases c
 where coalesce(p_status,'')='' or c.status=p_status;
 select coalesce(jsonb_agg(jsonb_build_object(
  'case_id',v.id,'application_id',v.application_id,'applicant_id',v.applicant_id,
  'matched_application_id',v.matched_application_id,'matched_clinic_id',v.matched_clinic_id,
  'status',v.status,'created_at',v.created_at,'reviewed_at',v.reviewed_at,'reviewed_by',v.reviewed_by
 ) order by v.created_at desc),'[]'::jsonb) into result_rows from
 (select c.*,a.applicant_id from health_private.professional_identity_review_cases c
 join public.professional_onboarding_applications a on a.id=c.application_id
 where coalesce(p_status,'')='' or c.status=p_status
 order by c.created_at desc,c.id desc limit 20 offset p_offset) v;
 return jsonb_build_object('total',total_count,'cases',result_rows,'page_size',20,'offset',p_offset);
end $body$;
revoke all on function public.admin_professional_identity_cases(text,integer) from public,anon;
grant execute on function public.admin_professional_identity_cases(text,integer) to authenticated;

create function public.decide_professional_identity_case(p_case_id uuid,p_decision text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare current_case health_private.professional_identity_review_cases%rowtype;
begin
 if (select auth.uid()) is null or not health_private.is_senior_account_enforcer()
 then raise exception 'Independent senior administrator permission required';end if;
 if p_decision not in ('needs_evidence','not_duplicate','confirmed_duplicate')
    or p_reason is null or char_length(btrim(p_reason)) not between 15 and 2000
 then raise exception 'Valid documented identity review decision required';end if;
 select * into current_case from health_private.professional_identity_review_cases where id=p_case_id for update;
 if not found then raise exception 'Identity review case not found';end if;
 if current_case.status=p_decision then raise exception 'Identity review unchanged';end if;
 if exists(select 1 from public.professional_onboarding_applications a
    where a.id=current_case.application_id and a.applicant_id=(select auth.uid()))
 then raise exception 'Independent reviewer required';end if;
 update health_private.professional_identity_review_cases
 set status=p_decision,private_reason=btrim(p_reason),reviewed_by=(select auth.uid()),reviewed_at=now()
 where id=current_case.id;
 insert into health_private.professional_identity_review_audit
 (case_id,reviewer_id,previous_status,next_status,reason)
 values(current_case.id,(select auth.uid()),current_case.status,p_decision,btrim(p_reason));
 return true;
end $body$;
revoke all on function public.decide_professional_identity_case(uuid,text,text) from public,anon;
grant execute on function public.decide_professional_identity_case(uuid,text,text) to authenticated;

-- Exact verified contact reuse is a senior-only investigative signal.
-- Auth ordinarily prevents duplicate emails; never auto-ban or imply detection
-- of new identities, phone ownership or credential forgery.
create function public.senior_verified_contact_matches(p_account uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result_rows jsonb;
begin
 if (select auth.uid()) is null or not health_private.is_senior_account_enforcer()
 then raise exception 'Independent senior administrator permission required';end if;
 if not exists(select 1 from auth.users where id=p_account) then raise exception 'Account not found';end if;
 select coalesce(jsonb_agg(jsonb_build_object('account_id',m.id,'basis',m.match_basis)),'[]'::jsonb)
 into result_rows from (
  select b.id,'verified_email' as match_basis from auth.users a join auth.users b on b.id<>a.id
  where a.id=p_account and a.email_confirmed_at is not null and b.email_confirmed_at is not null
   and nullif(lower(btrim(a.email)),'') is not null
   and lower(btrim(a.email))=lower(btrim(b.email))
  union all
  select b.id,'verified_phone' as match_basis from auth.users a join auth.users b on b.id<>a.id
  where a.id=p_account and a.phone_confirmed_at is not null and b.phone_confirmed_at is not null
   and length(pg_catalog.regexp_replace(coalesce(a.phone,''),'[^0-9]','','g'))>=10
   and pg_catalog.regexp_replace(a.phone,'[^0-9]','','g')=
       pg_catalog.regexp_replace(b.phone,'[^0-9]','','g')
  limit 25
 ) m;
 return jsonb_build_object('candidate_matches',result_rows,
 'policy','Human review only; exact verified contact reuse is not proof of identity.');
end $body$;
revoke all on function public.senior_verified_contact_matches(uuid) from public,anon;
grant execute on function public.senior_verified_contact_matches(uuid) to authenticated;
