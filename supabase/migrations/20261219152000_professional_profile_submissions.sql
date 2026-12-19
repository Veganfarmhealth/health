create table public.professional_profile_submissions (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id) on delete cascade,
 submitted_by uuid not null default auth.uid() references auth.users(id),
 proposed_changes jsonb not null check (jsonb_typeof(proposed_changes)='object' and proposed_changes <> '{}'::jsonb and octet_length(proposed_changes::text)<=20000 and (proposed_changes - array['doctor_name','qualifications','registration_number','registration_authority','specialization','experience_years','address','phone','whatsapp','species','services','description','opening_hours','name','city','state','pin_code'])='{}'::jsonb),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 submitted_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 review_remarks text not null default '' check(length(review_remarks)<=2000),
 check ((status='pending' and reviewed_by is null and reviewed_at is null) or (status in ('approved','rejected') and reviewed_by is not null and reviewed_at is not null and reviewed_by<>submitted_by))
);
alter table public.professional_profile_submissions enable row level security;
revoke all on public.professional_profile_submissions from public,anon,authenticated;
grant select on public.professional_profile_submissions to authenticated;
grant insert(clinic_id,proposed_changes) on public.professional_profile_submissions to authenticated;
grant update(status,review_remarks) on public.professional_profile_submissions to authenticated;
create policy profile_submission_read on public.professional_profile_submissions for select to authenticated using ((select health_private.is_health_admin()) or exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_profile_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy profile_submission_create on public.professional_profile_submissions for insert to authenticated with check (submitted_by=(select auth.uid()) and status='pending' and exists(select 1 from public.vetnow_staff s where s.clinic_id=professional_profile_submissions.clinic_id and s.user_id=(select auth.uid()) and s.professional_role in ('clinic_owner','veterinarian','clinic_administrator')));
create policy profile_submission_review on public.professional_profile_submissions for update to authenticated using ((select health_private.is_health_admin()) and status='pending' and submitted_by<>(select auth.uid())) with check ((select health_private.is_health_admin()) and submitted_by<>(select auth.uid()) and status in ('approved','rejected'));
create function health_private.profile_submission_review_stamp() returns trigger language plpgsql set search_path='' as $$ begin
 if old.status<>'pending' or new.status not in ('approved','rejected') or not health_private.is_health_admin() or auth.uid() is null or auth.uid()=old.submitted_by then raise exception 'Independent platform administrator review required'; end if;
 new.reviewed_by:=auth.uid(); new.reviewed_at:=now(); return new;
end $$;
revoke all on function health_private.profile_submission_review_stamp() from public,anon,authenticated;
create trigger profile_submission_review_stamp before update on public.professional_profile_submissions for each row execute function health_private.profile_submission_review_stamp();
create index profile_submission_clinic_status on public.professional_profile_submissions(clinic_id,status,submitted_at desc);
comment on table public.professional_profile_submissions is 'Private proposed profile changes. Approval records a review decision only; publication requires the existing administrator clinic editing and Trust Passport verification workflow.';
