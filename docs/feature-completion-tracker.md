# Veganfarm Health — Evidence-based feature completion tracker

Updated in Phase 13 from the integrated QA branch. This tracker **does not** certify production deployment or externally validated clinical operations.

## Completion rules

- **Engineering complete**: all original functional acceptance criteria implemented (not merely a passing partial test).
- **Integrated QA passed**: exact final commit's full integrated workflow successful, including genuine isolated Supabase roles and browser regressions.
- **Hosted acceptance**: real QA-hosted Auth/Storage/Realtime and real independently vetted provider/onboarding sessions, where applicable.
- **Production certified**: release approval after security, accessibility, operational and rollback checks on the actual release candidate. **None certified.**
- Count only original roadmap milestones, not isolated additions.

**Recorded baseline 9/19 (Features 01–09). Production certified 0/19.** The engineering milestone count is unchanged pending review of remaining original criteria and completion of current Phase 13 regression tests.

| Feature | Original capability | Engineering / integrated QA | Hosted / external acceptance | Production |
|---|---|---|---|---|
| 01 | Login and customer authentication | Previously recorded implemented; isolated Auth tests | Hosted sign-in review pending | No |
| 02 | Admin dashboard | Previously recorded implemented; isolated authorization tests | Production administrator operational review pending | No |
| 03 | Trust Passport | Previously recorded implemented; verification controls | Genuine practitioner validation pending | No |
| 04 | Advanced nearby discovery | Previously recorded implemented; isolated search tests | Real listing coverage pending | No |
| 05 | VetNow schedules | Previously recorded implemented; slot/conflict testing | Hosted calendar/clinic use pending | No |
| 06 | Hospital matching | Previously recorded implemented; capability checks | Provider capability validation pending | No |
| 07 | Rescue mode | Previously recorded baseline; revalidate full scope | Real rescuer acceptance pending | No |
| 08 | Transparent pricing | Previously recorded implemented; tests | Genuine clinic fee acceptance pending | No |
| 09 | Appointments | Previously recorded implemented; lifecycle QA | Real clinic booking acceptance pending | No |
| 10 | Professional portal | Substantial implementations; original criteria review still open | Hosted auth/team acceptance | No |
| 11 | Digital reception and QR | Substantial check-in, walk-in and browser QA | Physical QR camera/scanner workflow | No |
| 12 | Animal health ID | Owner/ownerless identity and access QA implemented; original criteria review open | Real rescuer/caregiver testing | No |
| 13 | Medical records and recovery | Private Storage, owner and caregiver grants (43 auth/16 browser in Phase 12), clinical timeline; end-to-end clinical workflows incomplete | Hosted Storage and independent clinical/security review | No |
| 14 | Multilingual AI assistant | Voice/text UI and mock-adapter tests; real inference disabled pending approval | Licensed provider, clinical safety and privacy approval | No |
| 15 | Emergency SOS | Public SOS browser QA, integrated provider discovery incomplete | Real independently verified emergency services | No |
| 16 | Live queue | Existing 34 authorization checks; Phase 13 customer and staff Realtime/session cleanup code commits d35b360, 2967aa2; dedicated reliability test coverage pending | Hosted Realtime, network and clinic sessions | No |
| 17 | Healthcare Network | Approved directory, verified links, referral lifecycle, destination inbox; Phase 13 material-edit/re-verification/privacy migration, UI and tests under integrated QA | Real provider identity and clinic-affiliation evidence, hosted referrals | No |
| 18 | Security and release | Audit/checklist and Phase 13 stricter provider and link verification-column grants under integrated QA | Independent security review, backup/restore rehearsal, release signoff | No |
| 19 | Premium experience | Responsive, visual, accessibility and performance suites exist; new pages/physical device pass still needed | Physical devices, screen readers, photography rights | No |

## Phase 13 active changes (isolated QA only)

- `d35b360b6f89d2f79ec3a01eb7a7d667a1251055`: customer queue session and Realtime stale-data protections.
- `2967aa293192012ec94bf19347568cd087c6fcea`: clinic-specific staff queue channel and request isolation.
- `1c861e282fb4e48fb51f99a515e1fdf389f43da0`: administrator-only provider editing; mandatory re-review on material changes; revoke linked affiliations and active referrals; restrict direct PostgREST review-column grants; private audit.
- `21a276ce72acaccb592c4a8babf8ef0b940f2dbd`: administrator editing, verified-review history and protected evidence queries.
- `a40c6f4283e0b0f22699a4c415b2299e2a16dab7`: genuine Auth/PostgREST security regression scenarios.
- `7a0aee382089735f44836b1c2d93f7ae3087f0ea`: genuine authenticated admin Chromium, mobile and axe test.
- The integrated QA workflow now replays the new migration and both test suites. **Do not mark them passing until the matching final SHA workflow succeeds.**

## Commander QA and SEO batch — 21 December 2026

- Integrated workflow [50863974097](https://github.com/Veganfarmhealth/health/actions/runs/50863974097) completed **failed** at `6b470c5`: premium and multilingual job succeeded; combined Supabase job failed on the first Feature 17 protected administrator browser assertion after its 59/59 local provider editing/privacy database checks passed. The test checked rendered provider rows immediately after the protected panel became visible, without waiting for the asynchronous review RPC to finish.
- [`bc9527c`](https://github.com/Veganfarmhealth/health/commit/bc9527cbcaf647ebcce41b821330e64464e351d5) makes the genuine signed-in provider browser test wait for the review row to render before retaining the exact-one-row assertion. No security assertions removed.
- [`acfbf0d`](https://github.com/Veganfarmhealth/health/commit/acfbf0dee0f2b36fd3cf948f179035ccb8d48c80) adds the existing favicon asset to Organization JSON-LD and Open Graph/Twitter metadata; this is a QA metadata change, not independently validated social preview imagery. Dedicated PNG/JPEG share artwork remains to be produced from approved official assets.
- Google ownership meta tag appears once in the inspected QA homepage; **public verification and indexing unconfirmed**. Repository About homepage URL is not yet set (admin operation outside available connector mutation surface).
- Runs on the exact latest commit remain **unverified/pending** as of this update. Do not upgrade the feature completion tally on this evidence. Browser emulation is not physical phone testing. No production changes were made.

## Specific open risks

1. Confirm schema-level and column-level PostgREST grants deny `verification_note`, `reviewed_by`, link `evidence_note` and `verified_by` to anonymous/customer/professional clients.
2. Confirm an edited provider cannot revive previously accepted referrals on fresh approval/affiliation.
3. Complete dedicated subscriber cleanup, session expiry, stale-response and multi-clinic adversarial browser tests.
4. Confirm hosted Auth, Storage and Realtime behavior with synthetic QA records; never use real patient data for destructive tests.
5. Complete original requirements, independently verify providers, run independent security, accessibility and rollback exercises before release.

Production `main` and production Supabase remain outside this QA change scope. PR #9 must stay draft and unmerged.

## Commander Feature 15 public emergency transport integration — 21 December 2026

- [`5560e6b`](https://github.com/Veganfarmhealth/health/commit/5560e6be13da4d23165ae09678175b2aeb6cbb3c): public `emergency.html` now separately queries the **existing** Feature 17 administrator-reviewed animal ambulance and animal transport directory with the same user-selected city/PIN and species. No new provider tables, paid services, dispatch requests, or fabricated availability. Results give call/directions and explicit no-dispatch/no-live-availability caveats. City/PIN is required for transport because the existing provider schema has no GPS coordinates. Clinic discovery remains independent so a failure in one directory need not hide the other. Missing clinic coordinates no longer yield fictitious straight-line distances.
- [`7224900`](https://github.com/Veganfarmhealth/health/commit/72249007e7950e5575122e18a6052454a9b8d39a): extends existing authenticated-infrastructure/anonymous-browser SOS regression with synthetic approved vs unreviewed, category, species and PIN transport fixtures, phone/directions assertions, truthful availability text and manual GPS-permission-denial fallback on 390px/1440px Chromium. Existing checks are preserved.
- **Status: implementation committed to QA; latest exact-head CI not yet confirmed successful.** No physical phone tests, real ambulance onboarding, service availability guarantees or production changes. Feature 15 engineering completion **not certified**. Next: inspect new combined QA result, fix any failures, then test live hosted QA and real independently approved providers only with permission.

## Commander continuation — Feature 15 safe failure regression (21 December 2026)

- Preserved all upstream Feature 15 integration commits `5560e6b`, `7224900` and `87e0c6e` and their existing assertions.
- [`1cfaeb1`](https://github.com/Veganfarmhealth/health/commit/1cfaeb11c2dbc62ae48fab2c552690752eee1e6f): clear transport cards before each new search and on RPC/network errors; do not leave prior transport results visible after a failure. No unreviewed listings, dispatch claims or persistence added.
- [`2e66716`](https://github.com/Veganfarmhealth/health/commit/2e6671674af382e70d3a440676a6eb9e514009dd): existing two-viewport anonymous Supabase Chromium regression now simulates a failed transport request, checks stale cards disappear and checks truthful error messaging. No prior assertions removed.
- Previous exact-head run [50865576781](https://github.com/Veganfarmhealth/health/actions/runs/50865576781) was still running when inspected; it does not validate the two subsequent commits. Latest exact-head integrated workflow must pass before Feature 15 QA status is promoted.
- Feature 15 still requires hosted QA, physical Android/iPhone acceptance, real independently vetted provider onboarding and safe live-service fallback review. No production deployment or real-time availability guarantees.

## Commander Feature 16 additional clinic permission regression — 21 December 2026

- [`c2a1f63`](https://github.com/Veganfarmhealth/health/commit/c2a1f6341628908ecc3c36ec5209a73626517402) extends genuine isolated-Supabase browser tests with deliberate receptionist access re-grant, repeated revocation while the clinic queue is selected, absence of leaked entries after revocation, and continued visibility of the separately authorized clinic. Existing assertions remain. No production records or external subscriptions used.
- These additional tests are **committed, not yet certified passing at the exact resulting branch SHA**. Real hosted Realtime reconnection, concurrent clients, actual physical devices, cancellation/expiry and independent security acceptance remain outstanding.

## Commander Feature 16 Realtime fallback and network recovery batch — 21 December 2026

- Starting QA head `678afd6a866c878920fab59febe4906a79ad0415` included [`c2a1f63`](https://github.com/Veganfarmhealth/health/commit/c2a1f6341628908ecc3c36ec5209a73626517402) genuine receptionist permission re-grant, repeated revocation, and cross-clinic isolation browser tests. Preserved all assertions.
- [`234f36d`](https://github.com/Veganfarmhealth/health/commit/234f36d21baab08719d36c039ffafb9ce7446134): professional queue recognizes Realtime CHANNEL_ERROR/TIMED_OUT/CLOSED and initiates authorized existing queue reload while preserving clinic-specific context/version guards. No new subscriptions, patient exposure or wait estimates.
- [`e784e3e`](https://github.com/Veganfarmhealth/health/commit/e784e3e16f33e95259acca28c9242a6ae34b0b7a): customer queue handles the same interruption statuses, with existing owner-only refresh and session expiry checks retained.
- [`3676fe8`](https://github.com/Veganfarmhealth/health/commit/3676fe8db4314d78dd295a3e9c417a0ed86357bd): authentic browser network-offline and reconnect regression checks that stale professional queue cards disappear and only the selected authorized clinic returns on recovery.
- Changes **not certified** until a complete exact-commit integrated QA run passes. Polling fallback is present; live hosted Realtime websocket reconnect and physical-device/network tests remain outstanding. Concurrent PostgreSQL queue numbering and stale optimistic queue transition tests already existed and were preserved. No production changes.

## Commander Feature 16 transient offline authentication handling — 21 December 2026

- [`68544f5`](https://github.com/Veganfarmhealth/health/commit/68544f5cc77632ff0643b59860d6f36b4c3ca69f) updates professional queue validation: an offline/retryable Supabase Auth network error must **not** be treated as proof that staff were signed out or permissions revoked. Visible rows are cleared, all server-side write checks remain, clinic context is retained for a fresh check after reconnect. Actual missing/mismatched/invalid sessions still revoke access.
- [`bcdb560`](https://github.com/Veganfarmhealth/health/commit/bcdb560c61a86d933135a99f81914f184b63ae7c) applies the equivalent owner-only queue privacy and reconnect behavior.
- [`4fb1396`](https://github.com/Veganfarmhealth/health/commit/4fb1396559868443109c2fe422b8e9236de8439e) adds genuine browser offline/recovery checks for both professional and customer queues without weakening signout, clinic-isolation or revocation assertions.
- **Engineering change committed; exact-head automated QA has not yet completed.** Hosted WebSocket reconnection, multiple concurrent physical clients, consent/privacy review, actual devices and production rollout remain unverified. Historical milestone counters unchanged. No production branch or hosted database modifications.

## Commander privacy regression — Feature 16 (21 December 2026)

- Preserve the previously committed temporary-offline Supabase authentication recovery changes through `3f1907ffcbc726f7b06ce30ae03e9b0c06935000`.
- [`174be63`](https://github.com/Veganfarmhealth/health/commit/174be63ec243e43e4c8a5d04d1bfb8e4b13edfc5): customer queue now blanks a previously displayed private walk-in receipt status before new authenticated refresh/receipt lookup. A failed authorization/network check no longer leaves the prior receipt text displayed.
- [`e383cfb`](https://github.com/Veganfarmhealth/health/commit/e383cfbed2a5a68d4d531419d29bd5ad3e4d58c3): extends genuine local Supabase browser regression by checking that receipt status is cleared during a fresh customer authorization cycle. Existing session, clinic role, logout and isolation assertions retained.
- Original integrated workflow [50866903828](https://github.com/Veganfarmhealth/health/actions/runs/50866903828) was running when inspected and is not evidence for subsequent commits. Complete exact-head CI, hosted Realtime, multiple client/physical device tests and clinical data retention review remain open. No production activity.

## Feature 16 delayed customer receipt response isolation — 21 December 2026

- [`366f0f8`](https://github.com/Veganfarmhealth/health/commit/366f0f8c64ad3f234bc744ef8a544f2b018be1ab): invalidates all prior asynchronous private walk-in receipt lookups on customer refresh, sign-out and a newer lookup request. Supabase results are checked against both genuine session identity and request sequence before rendering. Transient offline checks do not falsely revoke the local session but never authorize access.
- [`dc38011`](https://github.com/Veganfarmhealth/health/commit/dc38011ad6f81ed867c4c04affc0c6d3c7971f0a): genuine isolated PostgREST signed-in Chromium regression holds a **successful** private receipt RPC response, performs a fresh customer authorization refresh, and verifies that the delayed response cannot repopulate private receipt status. Retains previous login, clinic, permission and offline checks.
- **Exact-head integrated QA is pending; do not claim successful tests or feature certification yet.** No production mutations, no real medical data or external paid services. Hosted WebSocket and real mobile acceptance remain separate.

## Commander Feature 13 active caregiver privacy regression — 21 December 2026

- Preserved all existing Feature 16 late-response, offline recovery, queue security and browser assertions through `7c18a924e4a993dbdf0abc227843a79aaa602d59`.
- [`350ed71`](https://github.com/Veganfarmhealth/health/commit/350ed714fb688ac0115543bde31c2c80110a2716): clears previously displayed caregiver attachment cards before revalidating grants; checks session epoch after mediated access and Storage download before creating a browser object URL, preventing a completed in-flight download from surfacing after account change. Server-side Storage RLS remains the authoritative revocation gate.
- [`43ab4c0`](https://github.com/Veganfarmhealth/health/commit/43ab4c00bf6fabd2a0d34942295c287ef351eb42): extends genuine local GoTrue/Storage Chromium caregiver test with owner-driven revocation while caregiver page stays open, direct Storage denial, and a newly authorized invitation before access returns. All existing download, audit, signout, and self-revocation assertions retained.
- **Await exact-head integrated workflow success; no Feature 13 certification yet.** Hosted Storage revocation latency, copied/downloaded file limits, physical-device acceptance, independent security review and medical privacy policies remain open. No real medical data or production services were touched.

## Consolidated security and reliability batch — 21 December 2026

**Evidence before this batch:** Exact original-head [integrated run 50867577750](https://github.com/Veganfarmhealth/health/actions/runs/50867577750) finished **failure**. Premium/multilingual job passed (including 405 sitewide and 162 responsive accessibility smoke checks). The combined application job passed 59/59 provider edit/privacy authorization checks, then failed on a provider-admin browser assertion that the **entire** shared QA review list contained exactly one row. Multiple synthetic providers from earlier suites are legitimate; that assertion needed to identify this one fixture, without removing administrator authorization or exact-one-result checks.

**Coordinated QA changes (one atomic branch push):**

- Feature 13: caregiver download is reauthorized by an independent server-side mediated RPC **after** Storage returns bytes and before the browser constructs a download URL. Current session, selected account, grant expiration, scope and page generation are rechecked. Previously returned grant cards and stale responses are cleared or ignored. Server-side Storage RLS remains authoritative; a revoked grant is not claimed to erase a file already saved on a device.
- Feature 13 genuine synthetic Chromium tests: deliberately hold an already-authorized Storage HTTP response until after independent owner revocation, separately until permission expiry, and separately until genuine sign-out. Assert no obsolete medical download is emitted; test revocation, fresh explicit re-consent, and private Storage denial without weakening existing coverage.
- Feature 16: two independent authenticated staff browser contexts use the same clinic queue; validate server-audited queue transition and independent revocation enforcement. Retains existing owner-only view, multi-clinic isolation, offline recovery and existing parallel database token tests. Hosted WebSocket and physical concurrent-client acceptance remain outstanding.
- Feature 17/18: administrator provider review DOM rows now retain stable server-issued provider identifiers, and the genuine admin Chromium test scopes **all** interactive verification/edit/history assertions to its own provider fixture, with exactly one matching row still mandatory. Fixes shared-fixture test isolation, not the protected DB/RLS checks.
- All test data is synthetic in disposable local Supabase. No production/main/paid service changes or PR merge. **Do not update 9/19 engineering baseline or 0/19 production certification without a fully passing exact-SHA integrated run and remaining acceptance evidence.** Hosted Auth/Realtime/Storage, medical retention and physical devices remain explicit blockers.

## Features 12 and 16 — 22 December accelerated sprint

- Source commit [d353aba](https://github.com/Veganfarmhealth/health/commit/d353aba2ca978684877ff737a75dc7f0682ee7e7): downloadable opaque private QR card, session-checked printing, concurrent first identity issuance and same-check-in queue registration assertions, competing same-version transitions, priority ordering. New assertions pending exact-source CI.
- Prior source [6049558](https://github.com/Veganfarmhealth/health/commit/6049558a90927d2062977ae8630992ae3718ef60): dedicated Feature 12 [51063949104](https://github.com/Veganfarmhealth/health/actions/runs/51063949104) passed, job 157667228316 logs confirm 36 database and 18 authenticated Chromium assertions. Not evidence for later source.
- Latest source workflows: [51064825503](https://github.com/Veganfarmhealth/health/actions/runs/51064825503), [51064825504](https://github.com/Veganfarmhealth/health/actions/runs/51064825504), [51064825543](https://github.com/Veganfarmhealth/health/actions/runs/51064825543); final conclusions pending at recording.
- Hosted QA xwydripnpvjjdywhjjag read-only schema probe found animal_health_ids, animal_identity_photos, clinic_queue_entries and clear_animal_identity_photo_if_path(uuid,text) absent. Prerequisite chain must be reviewed; no hosted migration executed. No physical device or production acceptance.
- Remaining: medical consent integration, optional microchip, caregiver/transfer acceptance, automatic queue registration, additional lifecycle states, role-specific clinical priority, call-next and reliable waiting metrics. No fabricated ETA or verification.
- Recorded milestones remain 9/19; production certified 0/19. Main b82d8128 and draft unmerged PR #9 preserved.


## 25 December 2026 — QA advisor finding and corrective migration

- Hosted QA advisor inspection identified two identical partial unique indexes on `public.appointment_requests`: `appointment_one_active_customer_slot` and `vetnow_customer_slot_unique` (same `(user_id, slot_id)` key and active-status predicate). The duplicate was confirmed by `pg_indexes` on isolated hosted QA; this is a performance/redundancy finding, not evidence of an authorization bypass.
- Added `20261225180000_remove_duplicate_appointment_slot_index.sql` to remove only the redundant `appointment_one_active_customer_slot` index, retaining `vetnow_customer_slot_unique` as the canonical uniqueness guard. The migration checks that the retained index exists before completing.
- Integrated disposable migration replay and 56-migration full-history replay counts updated to include the corrective migration. These changes are **pending exact-commit CI**; no hosted QA migration was applied and no production database was touched.
- Completion remains **9/19 engineering milestones and 0/19 production certified**. The duplicate-index correction is not a full roadmap milestone.

## 26 December 2026 — acceptance snapshot for the original five-feature completion directive

This is an evidence ledger, not a milestone completion claim. QA branch `veganfarm-integration-qa` has integrated implementations in Features 10, 13, 15, 16 and 17. Do not confuse the presence of code, passing partial suites or an administrator's review with independently verified clinical operation.

| Original milestone | Implemented evidence in current QA branch | Remaining acceptance gate (must pass before engineering-complete) |
|---|---|---|
| 10 — Health Pro | Private professional application, independent administrator decision and authenticated browser QA; professional staffing and dashboards. | Full original role, registration, staff revoke, appointments and medical permission matrix; evidence of separate real veterinary credential verification, not just approval. |
| 13 — Medical Records | Private file quarantine, owner download authorization audit, scoped clinic grants, caregiver revocation, vaccinations and recovery timeline. | Confirm complete lifecycle (including deletion/reconciliation), all download avenues audit limits, hosted Storage/privacy and adverse network/device behavior. |
| 15 — SOS | Emergency clinic and reviewed transport discovery, mobile mock+authenticated browsing and failure-state controls. | End-to-end caller journey on actual mobile devices; independent service capability verification; no claim of ambulance dispatch or live availability. |
| 16 — Live Digital Queue | Atomic call-next and emergency ordering; concurrency/idempotent tokens, RLS, role isolation, private receipts and Realtime interruption fallback. | Hosted multi-client Realtime/offline and device tests; clinic-approved, evidence-based ETA metric, or explicit honest no-ETA design acceptance. |
| 17 — Healthcare Network | Admin-reviewed providers, protected edits, clinic linking, private referral inbox and consent-controlled referral sharing. | Full lifecycle and revoke/expiry acceptance, independent provider proof, hosted consent and physical workflow tests. |

**CI evidence (do not conflate commits):** workflow [51935832039](https://github.com/Veganfarmhealth/health/actions/runs/51935832039) on `acc307fb` was **cancelled**, although its premium/multilingual job passed. Workflow [51957089375](https://github.com/Veganfarmhealth/health/actions/runs/51957089375) succeeded on `cb10078b`, but does not validate later commits. Exact branch head `4d311363` introduces authenticated professional-onboarding browser tests; its [integrated QA run 51961660240](https://github.com/Veganfarmhealth/health/actions/runs/51961660240) was still in progress when inspected. Never treat a cancelled or pending run as passing.

**Scope and decision:** No production branch, deployed application, paid service, or hosted medical database changes are authorized by this acceptance ledger. Keep PR #9 draft and unmerged; maintain 9/19 engineering and 0/19 production certified until full acceptance is substantiated. Subsequent development must finish the original workflows rather than count isolated regressions or documentation as completed features.
