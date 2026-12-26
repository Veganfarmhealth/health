-- Extend independent onboarding review with a correction-required outcome.
-- Existing decisions remain immutable; corrected applications are new submissions.
do $$ declare c record; begin
 for c in select conname from pg_catalog.pg_constraint where conrelid='public.professional_onboarding_applications'::regclass and contype='c' and pg_catalog.pg_get_constraintdef(oid) like '%status%' loop
 execute format('alter table public.professional_onboarding_applications drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.professional_onboarding_applications
 add constraint onboarding_status_valid check(status in ('pending','approved','rejected','correction_required')),
 add constraint onboarding_review_integrity check(
 (status='pending' and reviewed_by is null and reviewed_at is null)
 or (status in ('approved','rejected','correction_required') and reviewed_by is not null and reviewed_at is not null and reviewed_by<>applicant_id));
create or replace function public.review_professional_onboarding(
 p_application_id uuid,p_decision text,p_review_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare requested public.professional_onboarding_applications%rowtype;
begin
 if (select auth.uid()) is null or not health_private.is_health_admin() then
  raise exception 'Platform administrator review required';
 end if;
 if p_decision not in ('approved','rejected','correction_required') or p_review_note is null
   or length(btrim(p_review_note)) < 15 or length(p_review_note) > 2000 then
  raise exception 'A valid decision and substantive private review note are required';
 end if;
 select * into requested from public.professional_onboarding_applications
 where id=p_application_id for update;
 if not found or requested.status<>'pending' or requested.applicant_id=(select auth.uid()) then
  raise exception 'Pending independent application required';
 end if;
 update public.professional_onboarding_applications
  set status=p_decision,review_note=btrim(p_review_note),
      reviewed_by=(select auth.uid()),reviewed_at=now()
 where id=requested.id;
 return true;
end $$;
revoke all on function public.review_professional_onboarding(uuid,text,text) from public,anon;
grant execute on function public.review_professional_onboarding(uuid,text,text) to authenticated;
