-- Feature 10 Stage 4A: repeatable non-mutating profile submission security checks.
do $checks$
begin
 if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='professional_profile_submissions' and c.relrowsecurity)
 then raise exception 'Profile submissions require RLS'; end if;
 if has_table_privilege('anon','public.professional_profile_submissions','SELECT')
 or has_table_privilege('anon','public.professional_profile_submissions','INSERT')
 or has_table_privilege('anon','public.professional_profile_submissions','UPDATE')
 then raise exception 'Anonymous privileges must be revoked';end if;
 if has_column_privilege('authenticated','public.professional_profile_submissions','submitted_by','INSERT')
 or has_column_privilege('authenticated','public.professional_profile_submissions','status','INSERT')
 or has_column_privilege('authenticated','public.professional_profile_submissions','reviewed_by','UPDATE')
 or has_column_privilege('authenticated','public.professional_profile_submissions','reviewed_at','UPDATE')
 or has_column_privilege('authenticated','public.professional_profile_submissions','proposed_changes','UPDATE')
 then raise exception 'Protected submission columns are writable';end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='professional_profile_submissions'
   and policyname='profile_submission_create' and with_check like '%veterinarian%'
   and with_check like '%clinic_administrator%')
 then raise exception 'Missing authorized submission policy';end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='professional_profile_submissions'
   and policyname='profile_submission_review' and qual like '%is_health_admin%'
   and qual like '%submitted_by%')
 then raise exception 'Missing independent administrator reviewer policy';end if;
 if to_regclass('public.professional_profile_submissions') is null then raise exception 'Missing private submissions';end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.professional_profile_submissions'::regclass
   and tgname='profile_submission_review_stamp' and not tgisinternal)
 then raise exception 'Missing review stamp trigger';end if;
end $checks$;
select 'PASS: profile submissions RLS, anonymous denial, protected fields, scoped submission, independent admin review, review trigger' as result;
