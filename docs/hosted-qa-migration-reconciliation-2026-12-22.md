# Veganfarm Health — Hosted QA migration reconciliation gate

**Date:** 2026-12-22 (IST)  
**GitHub verified head:** `005020663701fc713cbe8dd62f2ff4729c7eae42`  
**Isolated QA project (ONLY):** `xwydripnpvjjdywhjjag`  
**Production project (never touch):** `fkktmbffvwyhgcbppwtv`  
**QA pull request:** [draft PR #9](https://github.com/Veganfarmhealth/health/pull/9)  

## Observed state — read-only connector verification

- Local disposable-Supabase integrated workflow [#51067738161](https://github.com/Veganfarmhealth/health/actions/runs/51067738161) passed both jobs on exact commit `0050206`. This is **not** hosted acceptance.
- Supabase `list_migrations` on isolated QA returned **31 migration history entries**, from `20261220061133_clinic_directory` to `20261220061410_secure_public_directory_projections`.
- GitHub branch contains **55 SQL migration files** (including `001_clinics.sql` and earlier timestamped migrations) and **27 later feature SQL files**, beginning `20261220130000_reception_checkin_stage1.sql` and ending `20261222160000_auto_queue_after_checkin.sql`.
- The older GitHub migration timestamps **do not equal** the versions in the hosted QA history, even for analogous previously-applied capabilities. **Never use an unreviewed `supabase db push` or assume the old files can be replayed.** A version-to-schema baseline crosswalk is necessary first.
- A read-only `to_regclass` check returned **NULL** for `public.reception_qr_tokens`, `public.reception_walkins`, `public.animal_health_ids`, `public.animal_medical_documents`, `public.medical_document_grants`, `public.clinic_queue_counters`, `public.clinic_queue_entries`, `public.animal_clinical_consents`, `public.animal_vaccinations` and `public.professional_staff_invitations`. The existing `public.vetnow_staff` table **does** resolve.
- No hosted schema migrations, Auth users, Storage objects or test records were created or modified in this audit. Production was not queried or changed.

## Readiness gate (must pass BEFORE hosted mutation)

1. Record a complete hosted QA schema-only baseline and all 31 existing migration bodies/versions; compare to committed repository migrations and the disposable local `tests/local-qa/application-schema.sql` baseline. Treat version similarity and object-name similarity as insufficient proof of equivalence.
2. Classify each repository migration as **already applied with alternate version**, **not applied**, or **conflicting/ambiguous**, with object/column/function signatures and RLS policy evidence.
3. Document dependencies and expected order for the 27 later feature SQL files. Pay attention to appointment/reception, rescue identity, medical Storage quarantine, live queue, clinical consents, professional invitations, and automatic check-in trigger. Do not cherry-pick a late migration.
4. Check each migration for dangerous `DROP`/`ALTER`/permission changes and implicit privilege grants. Ensure all new exposed tables use RLS, `SECURITY DEFINER` functions enforce roles and have restricted `EXECUTE`, and private Storage remains private.
5. Run a full ordered replay against a **disposable copy representing the current hosted QA schema** with synthetic fixtures; verify no divergence and that all existing appointments/roles remain intact.
6. Before applying anything to hosted QA: confirm an isolated QA recovery snapshot/rollback procedure, migration history strategy, exact commit lock, and no real patient records. Do not rewrite history or stamp applied migrations just to silence conflicts.
7. Apply **only** reviewed, compatible and not-yet-applied migrations **in dependency order** to `xwydripnpvjjdywhjjag`. Record exact SQL migration versions and responses. Never target production `fkktmbffvwyhgcbppwtv`.
8. Revalidate hosted Google/email auth callbacks, role revocation, Storage quarantine and real-scanner absence, owner/caregiver isolation, check-in/queue atomicity, medical consent, QR privacy, Realtime reconnect and mobile browser workflows using only synthetic QA data.
9. Obtain independently reviewed RLS/security/clinical approval and separate physical-device testing. Local CI GREEN is not production certification.

## Read-only hosted QA inspection SQL

```sql
select version,name from supabase_migrations.schema_migrations order by version;
select to_regclass('public.reception_checkins') as reception_checkins,
       to_regclass('public.animal_health_ids') as animal_health_ids,
       to_regclass('public.clinic_queue_entries') as clinic_queue_entries,
       to_regclass('public.animal_clinical_consents') as animal_clinical_consents,
       to_regclass('public.animal_medical_documents') as animal_medical_documents,
       to_regclass('public.professional_staff_invitations') as staff_invitations;
select schemaname,tablename,policyname,permissive,roles,cmd
  from pg_policies
  where schemaname in ('public','storage')
  order by schemaname,tablename,policyname;
```

**Recorded completion remains 9/19 engineering milestones and 0/19 production-certified**. Hosted QA acceptance, physical devices and independent security review remain outstanding. No production deployment, paid API or PR merge is authorized by this document.
