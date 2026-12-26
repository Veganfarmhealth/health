-- Consultation-authenticated reviews. No imported ratings or artificial Top Doctors.
-- Private author/appointment records are kept separate from public approved feedback.
create table public.verified_consultation_reviews (
 id uuid primary key default pg_catalog.gen_random_uuid(),
 appointment_id uuid not null unique references public.appointment_requests(id) on delete restrict,
 clinic_id uuid not null references public.clinics(id) on delete restrict,
 author_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
 rating smallint not null check(rating between 1 and 5),
 feedback text not null check(char_length(btrim(feedback)) between 15 and 2000),
 review_status text not null default 'pending' check(review_status in ('pending','published','rejected','flagged')),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,
 moderation_note text not null default '' check(char_length(moderation_note)<=2000),
 doctor_reply text check(char_length(btrim(doctor_reply)) between 15 and 1000),
 replied_by uuid references auth.users(id),replied_at timestamptz,
 created_at timestamptz not null default now(),
 check((reviewed_by is null)=(reviewed_at is null)),
 check((doctor_reply is null and replied_by is null and replied_at is null)
    or (doctor_reply is not null and replied_by is not null and replied_at is not null))
);
create index verified_reviews_clinic_status on public.verified_consultation_reviews(clinic_id,review_status,created_at desc);
create index verified_reviews_moderation on public.verified_consultation_reviews(review_status,created_at);
alter table public.verified_consultation_reviews enable row level security;
revoke all on public.verified_consultation_reviews from public,anon,authenticated;
grant select on public.verified_consultation_reviews to authenticated;
grant insert(appointment_id,clinic_id,author_id,rating,feedback)
 on public.verified_consultation_reviews to authenticated;
create policy verified_review_private_select on public.verified_consultation_reviews
 for select to authenticated
 using(author_id=(select auth.uid()) or (select health_private.is_health_admin()));
create policy verified_review_completed_consultation on public.verified_consultation_reviews
 for insert to authenticated
 with check(
 author_id=(select auth.uid()) and review_status='pending'
 and reviewed_at is null and reviewed_by is null and doctor_reply is null
 and exists(select 1 from public.appointment_requests a where a.id=appointment_id
   and a.user_id=(select auth.uid()) and a.clinic_id=clinic_id
   and a.status='completed')
 );
create policy health_account_active_gate on public.verified_consultation_reviews
 as restrictive for all to authenticated
 using((select health_private.health_account_usable()))
 with check((select health_private.health_account_usable()));

create table public.public_consultation_reviews (
 review_id uuid primary key references public.verified_consultation_reviews(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id) on delete restrict,
 rating smallint not null check(rating between 1 and 5),
 feedback text not null,
 doctor_reply text,
 reviewed_at timestamptz not null,
 created_at timestamptz not null
);
create index public_consultation_reviews_clinic on public.public_consultation_reviews(clinic_id,reviewed_at desc);
alter table public.public_consultation_reviews enable row level security;
revoke all on public.public_consultation_reviews from public,anon,authenticated;
grant select on public.public_consultation_reviews to anon,authenticated;
create policy published_verified_clinic_reviews on public.public_consultation_reviews
 for select to anon,authenticated
 using(exists(select 1 from public.public_clinics c where c.id=clinic_id));
create policy health_account_active_gate on public.public_consultation_reviews
 as restrictive for all to authenticated
 using((select health_private.health_account_usable()))
 with check((select health_private.health_account_usable()));

create table public.verified_review_audit (
 id bigint generated always as identity primary key,
 review_id uuid not null references public.verified_consultation_reviews(id) on delete restrict,
 actor_id uuid not null references auth.users(id),
 event_kind text not null check(event_kind in ('submitted','moderated','doctor_replied')),
 details text not null default '',
 occurred_at timestamptz not null default now()
);
alter table public.verified_review_audit enable row level security;
revoke all on public.verified_review_audit from public,anon,authenticated;
grant select on public.verified_review_audit to authenticated;
create policy verified_review_audit_admin on public.verified_review_audit
 for select to authenticated using((select health_private.is_health_admin()));
create policy health_account_active_gate on public.verified_review_audit
 as restrictive for all to authenticated
 using((select health_private.health_account_usable()))
 with check((select health_private.health_account_usable()));

create table public.verified_review_reports (
 id uuid primary key default pg_catalog.gen_random_uuid(),
 review_id uuid not null references public.verified_consultation_reviews(id) on delete restrict,
 reporter_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
 reason text not null check(char_length(btrim(reason)) between 15 and 1000),
 reported_at timestamptz not null default now(),
 unique(review_id,reporter_id)
);
alter table public.verified_review_reports enable row level security;
revoke all on public.verified_review_reports from public,anon,authenticated;
grant select on public.verified_review_reports to authenticated;
grant insert(review_id,reporter_id,reason) on public.verified_review_reports to authenticated;
create policy verified_review_report_private on public.verified_review_reports
 for select to authenticated using(reporter_id=(select auth.uid()) or (select health_private.is_health_admin()));
create policy verified_review_report_published on public.verified_review_reports
 for insert to authenticated with check(reporter_id=(select auth.uid())
 and exists(select 1 from public.public_consultation_reviews p where p.review_id=review_id));
create policy health_account_active_gate on public.verified_review_reports
 as restrictive for all to authenticated
 using((select health_private.health_account_usable()))
 with check((select health_private.health_account_usable()));

-- No confidential author identifier is ever copied to the public review table.
create function health_private.sync_verified_review_public() returns trigger
 language plpgsql security definer set search_path='' as $body$
begin
 if new.review_status='published' then
  insert into public.public_consultation_reviews
   (review_id,clinic_id,rating,feedback,doctor_reply,reviewed_at,created_at)
  values(new.id,new.clinic_id,new.rating,new.feedback,new.doctor_reply,new.reviewed_at,new.created_at)
  on conflict(review_id) do update set rating=excluded.rating,feedback=excluded.feedback,
   doctor_reply=excluded.doctor_reply,reviewed_at=excluded.reviewed_at;
 else
  delete from public.public_consultation_reviews where review_id=new.id;
 end if;
 return null;
end $body$;
revoke all on function health_private.sync_verified_review_public() from public,anon,authenticated;
create trigger sync_verified_review_public after insert or update
 on public.verified_consultation_reviews for each row
 execute function health_private.sync_verified_review_public();

create function health_private.audit_verified_review_submission() returns trigger
 language plpgsql security definer set search_path='' as $body$
begin
 insert into public.verified_review_audit(review_id,actor_id,event_kind)
 values(new.id,new.author_id,'submitted');
 return null;
end $body$;
revoke all on function health_private.audit_verified_review_submission() from public,anon,authenticated;
create trigger audit_verified_review_submission after insert
 on public.verified_consultation_reviews for each row
 execute function health_private.audit_verified_review_submission();

create function public.moderate_verified_consultation_review(
 p_review uuid,p_decision text,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare r public.verified_consultation_reviews%rowtype;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Administrator required'; end if;
 if p_decision not in ('published','rejected','flagged')
  or p_reason is null or char_length(btrim(p_reason)) not between 15 and 2000
 then raise exception 'Valid moderation decision and reason required'; end if;
 select * into r from public.verified_consultation_reviews
  where id=p_review for update;
 if not found then raise exception 'Review unavailable'; end if;
 if r.author_id=(select auth.uid()) then raise exception 'Independent review required'; end if;
 if (r.review_status not in ('pending','flagged') and not
     (r.review_status='published' and p_decision='flagged')) then
  raise exception 'Unsupported review state transition';
 end if;
 if p_decision='published' and not exists(
   select 1 from public.clinics c
   where c.id=r.clinic_id and c.active is true and c.published is true
     and c.verification_status='approved') then
  raise exception 'Clinic verification required for public review';
 end if;
 update public.verified_consultation_reviews set review_status=p_decision,
  reviewed_at=now(),reviewed_by=(select auth.uid()),moderation_note=btrim(p_reason)
 where id=r.id;
 insert into public.verified_review_audit(review_id,actor_id,event_kind,details)
 values(r.id,(select auth.uid()),'moderated',p_decision||': '||btrim(p_reason));
 return true;
end $body$;
revoke all on function public.moderate_verified_consultation_review(uuid,text,text) from public,anon;
grant execute on function public.moderate_verified_consultation_review(uuid,text,text) to authenticated;

create function public.reply_to_verified_consultation_review(p_review uuid,p_reply text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare r public.verified_consultation_reviews%rowtype;
begin
 if (select auth.uid()) is null or not health_private.health_account_usable()
 then raise exception 'Active veterinarian session required'; end if;
 if p_reply is null or char_length(btrim(p_reply)) not between 15 and 1000
 then raise exception 'Valid veterinary reply required'; end if;
 select * into r from public.verified_consultation_reviews where id=p_review for update;
 if not found or r.review_status<>'published' or r.doctor_reply is not null
 then raise exception 'Published unanswered review required'; end if;
 if not health_private.can_operate(r.clinic_id,'clinical')
  or not exists(select 1 from public.vetnow_staff s
    where s.clinic_id=r.clinic_id and s.user_id=(select auth.uid())
      and s.professional_role='veterinarian') then
  raise exception 'Assigned veterinarian permission required'; end if;
 update public.verified_consultation_reviews set doctor_reply=btrim(p_reply),
  replied_by=(select auth.uid()),replied_at=now() where id=r.id;
 insert into public.verified_review_audit(review_id,actor_id,event_kind)
 values(r.id,(select auth.uid()),'doctor_replied');
 return true;
end $body$;
revoke all on function public.reply_to_verified_consultation_review(uuid,text) from public,anon;
grant execute on function public.reply_to_verified_consultation_review(uuid,text) to authenticated;

-- Community feedback is displayed only after >=5 independent consultations;
-- scores describe review submissions, not professional competence or availability.
create view public.verified_top_doctors with (security_invoker=true,security_barrier=true) as
select c.id as clinic_id,c.name,c.doctor_name,c.city,c.state,c.pin_code,c.specialization,
 count(p.review_id)::integer as review_count,
 round(avg(p.rating)::numeric,2) as average_rating
from public.public_clinics c
join public.public_consultation_reviews p on p.clinic_id=c.id
group by c.id,c.name,c.doctor_name,c.city,c.state,c.pin_code,c.specialization
having count(p.review_id)>=5;
revoke all on public.verified_top_doctors from public,anon,authenticated;
grant select on public.verified_top_doctors to anon,authenticated;

-- Preserve the platform-wide ban gate on all newly created exposed tables.
do $protect$ declare name text;
begin
 foreach name in array array['verified_consultation_reviews','public_consultation_reviews',
 'verified_review_audit','verified_review_reports'] loop
  execute pg_catalog.format(
   'create trigger health_account_write_gate before insert or update or delete on public.%I for each row execute function health_private.reject_enforced_account_mutation()',name);
 end loop;
end $protect$;
