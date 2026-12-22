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


## Hosted QA deeper schema/security validation — 22 December 2026

- At commit `7e410f39474695a68930e606d85444afdb987023`, [Integrated QA #51077156973](https://github.com/Veganfarmhealth/health/actions/runs/51077156973) completed **successfully** with both jobs green on the exact audit SHA. Still disposable/local, not hosted acceptance.
- Live **read-only** `pg_class` inspection of `xwydripnpvjjdywhjjag` shows 26 existing regular public tables with **RLS enabled**; the listed nine public-facing directory views have `security_invoker=true`. That is a partial schema review and does **not** certify RLS policy semantics.
- All 31 hosted migration versions remain the alternate `20261220061133` to `20261220061410` sequence. Existing `vetnow_staff` is present; reception, Animal Health ID, consent and queue feature tables remain missing.
- Supabase security advisor returned **one informational** `rls_enabled_no_policy` finding on `public.admin_users` (likely intentional deny-all; confirm original design) and **five warnings** for authenticated callers of `SECURITY DEFINER` functions: `cancel_own_appointment`, `clinic_appointment_action`, `request_appointment_reschedule`, `review_appointment_reschedule`, `withdraw_appointment_reschedule`. These may be intentional narrowly scoped RPC entrypoints; review complete function bodies, role checks, grants and revocation tests before altering. Simply revoking EXECUTE could break bookings.
- Confirmed all nine inspected public views use invoker security. This is **not** equivalent to checking every function, RLS expression, exposed grant or actual authenticated user session.
- **Decision: HOLD hosted migration writes.** Schema/version crosswalk, review of all later migrations, an isolated representative replay and verified recovery plan are incomplete. No `apply_migration` was called.


## Full migration crosswalk and static review — 22 December 2026

### A. Historical migration crosswalk (55 repository files vs 31 hosted records)

At the inspected QA branch snapshot, repository files 1–28 are the legacy foundation and repository files 29–55 are the 27 later feature migrations. The hosted history contains 27 matching legacy migration **names** plus four foundation records. The 27 matches have different version strings, so the mapping below is by exact migration name only; it is **not proof that the historical SQL bodies are byte-for-byte identical**.

| Repository migration | Hosted history record | Classification |
|---|---|---|
| `001_clinics.sql` | `20261220061133_clinic_directory` | Probable foundation counterpart; verify catalog signatures |
| `appointment_text_validation` | `20261220061155_appointment_text_validation` | Name match, version differs |
| `appointment_customer_cancellation` | `20261220061200_appointment_customer_cancellation` | Name match, version differs |
| `symptom_history` | `20261220061205_symptom_history` | Name match, version differs |
| `clinic_verification_admin` | `20261220061209_clinic_verification_admin` | Name match, version differs |
| `trust_passport` | `20261220061214_trust_passport` | Name match, version differs |
| `advanced_public_search` | `20261220061220_advanced_public_search` | Name match, version differs |
| `vetnow_slots` | `20261220061225_vetnow_slots` | Name match, version differs |
| `vetnow_completion` | `20261220061231_vetnow_completion` | Name match, version differs |
| `vetnow_capacity_dates` | `20261220061236_vetnow_capacity_dates` | Name match, version differs |
| `smart_capabilities` | `20261220061241_smart_capabilities` | Name match, version differs |
| `street_animal_rescue_mode` | `20261220061246_street_animal_rescue_mode` | Name match, version differs |
| `rescue_public_rls_hardening` | `20261220061252_rescue_public_rls_hardening` | Name match, version differs |
| `transparent_treatment_pricing` | `20261220061257_transparent_treatment_pricing` | Name match, version differs |
| `pricing_private_fields_hardening` | `20261220061302_pricing_private_fields_hardening` | Name match, version differs |
| `smart_appointment_lifecycle` | `20261220061307_smart_appointment_lifecycle` | Name match, version differs |
| `appointment_reschedule_scoped_authorization` | `20261220061312_appointment_reschedule_scoped_authorization` | Name match, version differs |
| `appointment_pending_reschedule_cancellation_cleanup` | `20261220061317_appointment_pending_reschedule_cancellation_cleanup` | Name match, version differs |
| `appointment_creation_rescue_species_hardening` | `20261220061324_appointment_creation_rescue_species_hardening` | Name match, version differs |
| `professional_staff_roles` | `20261220061329_professional_staff_roles` | Name match, version differs |
| `professional_role_scoped_operations` | `20261220061334_professional_role_scoped_operations` | Name match, version differs |
| `professional_profile_submissions` | `20261220061339_professional_profile_submissions` | Name match, version differs |
| `professional_rescue_submissions` | `20261220061345_professional_rescue_submissions` | Name match, version differs |
| `professional_team_management` | `20261220061350_professional_team_management` | Name match, version differs |
| `professional_notification_reads` | `20261220061355_professional_notification_reads` | Name match, version differs |
| `professional_preferences` | `20261220061401_professional_preferences` | Name match, version differs |
| `directory_invoker_security` | `20261220061405_directory_invoker_security` | Name match, version differs |
| `secure_public_directory_projections` | `20261220061410_secure_public_directory_projections` | Name match, version differs |

Three hosted foundation records have no separate same-named repository migration in the 55-file set: `verified_owner_admin`, `customer_profiles_and_animals`, and `appointment_requests`. They are currently **unmapped historical baseline** items, not safe to stamp or recreate. The `001_clinics.sql` to `clinic_directory` association is only a likely counterpart until column, constraint, index, trigger, function and policy definitions are compared.

### B. Later 27 migrations — static dependency and SQL risk review

All 27 later migration files (repository files 29–55) were enumerated and statically reviewed for DDL, grants/revokes and destructive statements. They have **not** been executed as a sequence in a disposable database.

| Order / migration family | Main objects and dependency notes | Static risk observations |
|---|---|---|
| 29 `reception_checkin_stage1` | `reception_checkins`; depends on clinics, appointments and `health_private.can_operate` | RLS, revoked broad table grants; authenticated read is clinic-permission or appointment-owner scoped |
| 30 `reception_qr_stage1b` | `reception_qr_tokens`, issue/verify RPCs | Opaque token hash; RPC-only token access; depends on reception check-in and appointment foundation |
| 31 `animal_health_id_stage1a` | `animal_health_ids`, issue RPC | Unique opaque ID; owner-scoped RLS; depends on customer animals and auth |
| 32 `ai_rate_windows` | private quota table and quota RPC | No symptom/IP storage; client table access revoked; depends on auth |
| 33 `reception_walkins` | walk-in table and duplicate-safe nonce | Clinic scoped; RLS; depends on clinics and professional role checks |
| 34 `ownerless_rescue_identity` | rescue registry, claims, audit and transfer tokens | RLS and explicit RPC grants; depends on auth, clinics/professional roles and Animal Health ID semantics |
| 35 `private_medical_documents` | medical document metadata and private Storage policies | Owner-scoped metadata/Storage policies; depends on animals and private bucket setup |
| 36 `medical_storage_rls_fix` | replaces Storage insert policy | Contains `DROP POLICY IF EXISTS` followed by replacement; policy change must be validated against bucket semantics |
| 37 `medical_storage_select_compat` | ownership helper and replacement Storage policies | Replaces three Storage policies; helper is executable by authenticated only; requires policy regression |
| 38 `medical_clinic_sharing` | expiring clinic grants, access audit, grant/revoke/read RPCs | Explicit authenticated RPC grants; depends on private medical documents, professional roles and Storage |
| 39 `live_clinic_queue` | queue counters, entries, audit and register/transition/priority/receipt RPCs | Clinic-scoped RLS; broad table grants revoked; authenticated RPCs; depends on appointments, walk-ins, roles and reception |
| 40 `clinical_timeline_recovery` | clinical consents, timeline, recovery updates and RPCs | Owner/clinic RLS and explicit authenticated RPC grants; depends on animal IDs, clinic identity and medical sharing |
| 41 `clinical_recovery_rls_correction` | replaces recovery read policy and helper | `DROP POLICY IF EXISTS` then recreate; verify helper role and RLS semantics |
| 42 `healthcare_network` | provider directory and admin create/review/active RPCs | Public SELECT is intentional directory access under RLS; admin mutations via authenticated RPCs |
| 43 `healthcare_referrals` | referral table and request/decision/revoke RPCs | RLS and explicit authenticated RPCs; depends on network providers, animals, clinics and consent |
| 44 `healthcare_clinic_links` | verified provider-clinic links; revises referral helpers | Depends on provider and referral migrations; function replacement must be tested with existing referral states |
| 45 `destination_referral_inbox` | destination inbox RPC | Depends on referral and clinic-link authorization |
| 46 `medical_caregiver_attachments` | caregiver grants, audit, invite/accept/revoke and Storage policy | RLS and explicit grants; depends on medical documents, Storage and auth |
| 47 `network_provider_edit_privacy` | private audit schema, provider edit/review functions and column grants | Adds private schema objects and alters provider constraints/grants; contains a `DROP CONSTRAINT IF EXISTS` before replacement check |
| 48 `animal_identity_private_photos` | private photo metadata and Storage policies | RLS, owner-scoped helpers and explicit grants; depends on Animal Health ID and private Storage |
| 49 `animal_identity_details_photo_removal` | animal identity fields and photo-clear RPC | Alters customer animal identity fields; depends on private photo metadata |
| 50 `owner_vaccination_records` | vaccination table and owner policies | Owner/recorder scoped RLS; depends on customer animals |
| 51 `medical_quarantine_gate` | scanner-clearance metadata and restrictive Storage policy | Depends on private medical document schema and Storage; must fail closed; no real scanner is supplied by this migration |
| 52 `appointment_transition_hardening` | replaces clinic appointment transition RPC | Depends on appointment lifecycle and role helpers; preserve authorization tests |
| 53 `professional_staff_invitations` | invitation table, accept/revoke RPCs and membership invalidation trigger | Depends on `vetnow_staff`, roles and auth; explicit authenticated grants |
| 54 `animal_photo_race_safe_cleanup` | compare-and-clear photo RPC | Depends on photo metadata and prior removal function |
| 55 `auto_queue_after_checkin` | private trigger function on reception check-in | Depends on queue registration RPC and reception table; ensure trigger idempotency and failure behaviour |

**Destructive statement scan:** no `DROP TABLE` or `DROP FUNCTION` was found in these 27 files. The identified drops are policy replacements in migrations 36, 37 and 41, plus the provider website constraint replacement in migration 47. These are still behaviour-changing operations and require before/after policy/constraint comparison. No file should be skipped merely because its DDL is additive.

### C. Privileged appointment function review

Read-only `pg_get_functiondef`, `proconfig` and EXECUTE-role inspection was completed for the five hosted advisor findings:

- All five functions have `search_path=""`.
- No `anon` EXECUTE access was observed.
- `cancel_own_appointment` and `withdraw_appointment_reschedule` select rows by `user_id=auth.uid()`.
- `request_appointment_reschedule` checks authenticated identity and appointment ownership, future/active state, clinic match, open target slot and pending-reschedule state.
- `clinic_appointment_action` checks authenticated identity, allowed status values, clinic appointment permission and separate clinical permission for completion/no-show.
- `review_appointment_reschedule` checks clinic appointment permission, pending state, active status, same-clinic open future slot and capacity while locking the appointment/slot rows.

This code review explains why authenticated EXECUTE is intentional for the exposed RPC workflows; it does **not** replace adversarial tests using customer, unrelated clinic, receptionist, veterinarian and revoked-role sessions. Keep the five RPCs callable by authenticated until those negative tests and the full grants/ownership review establish a safe alternative. The advisor warning alone is not a reason to revoke them.

### D. Replay/recovery gate — still blocked, exact reason

- Runtime probe in the available container found `git` only; `supabase`, `docker`, `psql`, `postgres` and `initdb` are absent.
- Creating a Supabase development branch provisions separate compute and can incur hourly charges. No such branch was created because no paid compute approval was supplied.
- No migration was applied to hosted QA; no migration history was stamped or rewritten.
- The hosted QA schema has not been cloned to a disposable database, so there is no honest replay or restore result to report.

**Current disposition:** static crosswalk and code-level security review completed; schema equivalence and replay remain unproven. Do not apply any of the 27 later migrations to hosted QA yet. Next safe execution requires either (a) founder approval for a costed isolated Supabase branch, or (b) a free disposable PostgreSQL/Supabase environment made available to the execution session. After replay, capture a pre-migration backup/snapshot and prove restoration before hosted QA writes.

## Disposable full-history replay — 22 December 2026

- Added `.github/workflows/full-history-migration-replay.yml`, using a GitHub-hosted runner and a disposable local Supabase stack. It is triggered by QA-branch migration/foundation changes or manual dispatch; it does not connect to either hosted Supabase project.
- The first clean-room attempt correctly stopped at migration 2 because `appointment_requests` was one of the three unmatched historical foundation records. A reconstructed local fixture was then added at `tests/local-qa/historical-foundation.sql`, covering the three unmatched records and the private admin helper needed by the legacy migrations. **This fixture is reconstructed from repository QA baseline evidence; it is not a schema-only export from hosted QA.**
- Final run [#51105284759](https://github.com/Veganfarmhealth/health/actions/runs/51105284759) completed **successfully** on commit `886ed905b544a043dd25b84a54113ef2740e0bd2`: all **55/55** repository SQL migrations executed in order on a disposable local Supabase database.
- Post-replay catalog inventory: **53/53 public tables have RLS enabled**; 9 public views exist. This is a structural inventory only, not a validation of every policy predicate, grant, function authorization path, or view data exposure.
- The local Supabase stack was stopped with `--no-backup` and discarded. No hosted QA or production migrations were applied; no production data was read or changed.
- **Remaining limitation:** successful clean-room replay against the reconstructed local foundation does not prove byte-for-byte or semantic equivalence with the current hosted QA schema. Hosted schema-only export comparison, adversarial role/policy regression, and backup/restore proof remain required before any hosted QA migration write. Production remains untouched and PR #9 remains draft/unmerged.

## Verified full replay and hosted schema comparison — latest gate

- Independent job-log verification confirms successful disposable historical replay [#51105284759](https://github.com/Veganfarmhealth/health/actions/runs/51105284759) at `886ed905b544a043dd25b84a54113ef2740e0bd2`: all 55 repository migrations executed, 53/53 public tables enabled RLS, 9 public views inventoried, and disposable services stopped. This requires the reconstructed `tests/local-qa/historical-foundation.sql` inserted after `001_clinics.sql`; the fixture is **not** an actual hosted schema dump.
- Current QA commit `f65d532675e6676590c20d8a425277af5dabab08` completed [Integrated QA #51105809982](https://github.com/Veganfarmhealth/health/actions/runs/51105809982) successfully.
- Read-only hosted QA SQL confirmed **27 existing public tables**, each with RLS enabled; their 27-table count is lower than the 53-table full replay because the 27 later migrations have not been hosted-applied. Hosted public tables have 452 columns, and an object-count inventory has been captured through the connected isolated QA project. This inventory alone **cannot** establish column-level, index, constraint, function or RLS policy equivalence.
- Critical caveat: the current replay workflow checks out `ref: veganfarm-integration-qa`, rather than pinning its input to `github.sha`. For historical reproducibility and branch-race safety, pin checkout to the triggering commit and record that SHA in the replay summary.
- Recovery proof is absent: `supabase stop --no-backup` discards the disposable database but does not exercise backup/restore or compare restored schema and row consistency. Restore must be a separate verified workflow gate.
- **HOLD all hosted migration writes** until a read-only hosted schema-only baseline is exported and compared against a representative disposable foundation; then perform adversarial authorization tests and a checked backup/restore. No production or hosted migration changes have been made by this audit.
