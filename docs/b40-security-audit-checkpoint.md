# B-40 — Security audit checkpoint

**Repository:** `Veganfarmhealth/health`  
**Audit branch:** `veganfarm-b31-auth-fixture-fix`  
**Checkpoint source:** `2a78809f8d7a8bea4b40b67e4973851b3e7ae04b`  
**Production main observed:** `b82d8128e0ca3fc776cfd4adc68c29f5da282e67`  
**Disposition:** IN PROGRESS — NOT SECURITY CERTIFIED; no production deployment or hosted database writes.

This is a source-level and isolated-QA checkpoint, not a penetration-test certificate. A review label means the component was inspected; it does not mean every path or original acceptance criterion has passed.

## Ten highest-priority security areas

| Priority | Area | Current evidence / concern | Next required verification |
|---|---|---|---|
| 1 | Authentication, PKCE, session lifecycle and account enforcement | Existing-session revocation and account enforcement migrations exist; exact B-18 tests exercise real local Auth. | Verify PKCE verifier binding, redirect allowlist, refresh rotation/replay, expiry, logout, suspension and reinstatement across every protected route and Storage operation. |
| 2 | RLS, SECURITY DEFINER and column grants | 103 SQL migrations; sampled high-impact RPCs use empty search paths and explicit grants. | Inventory every definer function, owner, EXECUTE grant, view security mode, table/column grant and policy composition; test all role pairs and direct DML. |
| 3 | Medical records and private Storage | Private buckets, session gates, caregiver/clinic grants and quarantine controls are implemented. | Verify each bucket operation, every signed-URL path, scanner trust chain, metadata-to-object binding, deletion/retention and cross-role access. Distinguish revocation from already downloaded bytes or unexpired bearer URLs. |
| 4 | Rescue evidence and support attachments | Two Edge Functions use a caller JWT for permission checks and a server-side service client for private Storage; uploads are signature-checked and quarantined. | Verify every RPC rechecks live session/current coordinator, idempotency, stale reservation cleanup, race-safe revocation, no download before independent clearance and no service-role bypass in browser code. |
| 5 | SOS, emergency-provider and clinic handover | Case access RPCs and receiving-clinic scoped inbox exist; dispatch/download claims are explicitly disabled. | Test unauthorized SOS/status changes, coordinator transfer, verified provider status, location minimization, handover acceptance and no live dispatch during QA. |
| 6 | Pricing, payment and audit integrity | Pricing discrepancy audit migration exists; earlier pricing approval RPC work is present. | Independently test draft/publication gates, post-approval mutation, clinic ownership, settlement arithmetic/idempotency, forged payment status and audit immutability. No real transactions. |
| 7 | QR, queue and emergency priority | Queue uses hashed random receipts, row locks, optimistic versions, clinic scoping and atomic call-next. | Verify QR replay/expiry and token generation; test cross-clinic and customer emergency-priority escalation; review who may set a clinical priority and require auditable clinical authority. |
| 8 | Professional verification, staff and admin separation | Role-scoped operation helper, verification stages, invitations and enforcement gates exist. | Test self-assignment, invite replay, revoked membership, suspended professionals, clinic reassignment, admin separation and restored-account reactivation. |
| 9 | Browser/API perimeter | Edge handlers have origin allowlists, method checks, bounded payloads, no-store responses and generic errors in sampled paths. | Full XSS/CSRF/redirect/IDOR/SSRF/CORS review; verify CSP, frame, HSTS, referrer and permissions headers on deployed responses. No runtime header conclusion yet. |
| 10 | Supply chain, secrets, logging and recovery | Edge imports use pinned Supabase JS version; repository inventory contains no dependency manifest/lockfile or in-repo hosting-header config. | Run approved dependency/advisory and secret scans; introduce reproducible lockfiles; inspect CI artifacts/logs; obtain backup evidence and perform a separately authorized disposable restore rehearsal. |

## 19-feature security matrix

Status key: **Inspected** = sampled relevant source reviewed; **Partial** = some exact local assertions exist; **Open** = full role matrix/independent acceptance not complete. None of these rows is production certification.

| Feature | Threat focus | Current security evidence | Remaining acceptance |
|---|---|---|---|
| 01 Customer authentication | Account takeover, PKCE, refresh/replay, session revocation | Auth and authorization test suites; current-session helper | Full redirect, expiry, replay, global logout and browser callback tests |
| 02 Doctor/clinic administration | Admin privilege escalation, cross-clinic mutation | Role-scoped operation helper and admin-only RPC patterns | Complete admin/clinic/reception role matrix and admin separation |
| 03 Trust Passport | Identity spoofing, forged verification and audit | Verification workflows and protected admin controls | Evidence provenance, correction/appeal and audit tamper tests |
| 04 GPS and nearby search | Location exposure, spoofed location, excess retention | Location-based search architecture inspected | Permission denial, minimization, retention and location access matrix |
| 05 VetNow availability | Unauthorized slot creation, leave bypass, booking races | Schedule/leave tests exist | Exact-head concurrency, suspended doctor and cross-clinic mutation tests |
| 06 Smart Hospital Matching | Unverified listings, manipulated capabilities | Verified directory controls exist | Capability evidence, ranking inputs and fabricated-provider negative tests |
| 07 Street Animal Rescue Mode | Rescue identity spoofing, case/evidence access | Rescue evidence coordinator checks and quarantine | Coordinator reassignment, cross-case, ownership and evidence lifecycle tests |
| 08 Transparent Treatment Pricing | Unauthorized approval, price tampering, audit deletion | Pricing audit and admin review migrations inspected | Full draft/publication, immutable history, clinic scope and settlement tests |
| 09 Smart Appointment Booking | IDOR, duplicate booking, unauthorized reschedule | 38 local authorization assertions previously passed on B-32 exact SHA | Repeat against current full exact SHA; broaden concurrent cancellation/reschedule and suspended-account tests |
| 10 Health Pro | Self-assigned role, invite abuse, revoked staff session | B-18 Chromium/WebKit and role-boundary suite previously passed on B-32 SHA | Current exact-head B-18 suite, complete onboarding/clinic activation and reinstatement |
| 11 QR/Digital Reception | QR replay, forged check-in, unauthorized walk-in | Reception/QR and queue tests exist | Expired/replayed QR, camera/physical device and all staff-role boundaries |
| 12 Animal Health ID | Identity takeover, caregiver overreach, cross-owner reads | Owner/caregiver consent and recovery tests exist | Full current exact-head run, ownerless rescue and identity-correction audit |
| 13 Medical Records/Recovery | Cross-owner file reads, signed URL leakage, caregiver revocation | Private Storage, session and quarantine controls inspected | Scanner evidence, doctor scope, deletion/retention, all bucket paths and expiry |
| 14 AI/Voice Assistant | Clinical prompt abuse, PII leakage, quota bypass | Inference disabled; input validation and authenticated quota boundary inspected | Provider/privacy approval and adversarial safety tests before enabling inference |
| 15 SOS | Fake emergencies, provider spoofing, location leakage | SOS browser coverage and rescue-case authorization exist | Synthetic status/escalation, provider verification and no-dispatch assurance |
| 16 Live Digital Queue | Token forgery/replay, cross-clinic access, priority abuse, races | Atomic call-next, queue locks, hashed receipt and cross-clinic tests | Current exact-head queue regression; privileged priority policy review; hosted Realtime |
| 17 Healthcare Network | Provider impersonation, referral leakage, review manipulation | Provider verification and referral workflows exist | Complete evidence, affiliation, referral, reviewer and audit tests |
| 18 Security/Launch | Cross-cutting authorization, deployment and recovery failures | Security release-readiness checklist exists | Independent audit, headers, secrets/dependencies, backup/restore and sign-off |
| 19 Premium UX | DOM injection, unsafe links, privacy leakage through analytics/assets | Static UI and accessibility suites exist | Full sink/URL scan, external script inventory, physical device and screen-reader testing |

## Confirmed execution findings

### B-34 exact-commit failure — corrected test expectation

At `816a7a690a4b3234d9e0293235a5aeada25d8b08`, the B-18 workflow replayed all historical migrations and the 38-assertion authorization suite passed. The new session-boundary test then failed because it expected an unscanned medical upload to become downloadable after account restoration.

This was an invalid test expectation, not evidence that quarantine should be relaxed.

- B-41 `549343c2757a3db5fba395ca99bb35e9b89f8447`: test now expects authorized recovery-photo access to return after restoration while raw medical evidence remains quarantined.
- B-42 `2be05191e14f62f65205a588abb5dda41b8ad994`: B-18 workflow triggers on and runs the session-boundary test.
- B-43 `a9379c96c67087f9394176e4ca6d3a6af7638ff5`: adds customer and cross-clinic receptionist negative tests for emergency-priority escalation.
- B-44 `2a78809f8d7a8bea4b40b67e4973851b3e7ae04b`: wires the queue regression into the full B-18 exact-commit workflow.

The cross-clinic priority tests verify unauthorized actors cannot elevate another clinic's queue. They do not settle whether receptionist staff should be permitted to flag emergencies within their own clinic; that is an explicit clinical-governance decision and must not be changed without Developer A/C coordination.

## Security headers, dependencies, secrets and recovery

- **Headers:** HTML source inspection found no meta CSP. Repository tree contains no `_headers`, `netlify.toml`, `vercel.json` or equivalent in-repo host header configuration. GitHub Pages runtime response headers have not been measured; verify actual deployed headers before assigning a severity or claiming absence.
- **Dependencies:** No package manifest or lockfile was found in the inspected branch inventory. Edge Function Supabase JS imports are pinned to `2.49.4`. Full advisory review is blocked until the runtime dependency inventory is made reproducible.
- **Secrets:** No secret-named files were found in the tracked path inventory. This is not a source-level secret scan or Git history scan. GitHub secret-scanning results were not accessible through this audit; do not claim zero exposed secrets.
- **Logging:** Sampled Edge handlers return generic errors and avoid logging patient payloads/JWTs. Full repository log sink, CI artifact and provider telemetry review remains open.
- **Backups:** No backup/restore evidence was available in this repository audit. Production backup state was not queried or modified. A separately authorized disposable restore rehearsal remains a release gate.

## Current exact-commit CI

- B-32 exact commit `05dbe300df6ddf5f7984e0149bc91a1371897452`: Local Auth and B-18 workflows passed.
- B-34 exact commit `816a7a690a4b3234d9e0293235a5aeada25d8b08`: B-18 failed at the new test expectation described above.
- B-41 exact commit Local Auth run `53109054446` was started against the corrected test.
- B-44 exact commit B-18 run `53109235932` was queued to run the complete migration replay, Auth/authorization tests, session-boundary regression, and queue regression.
- At the time of writing, the B-41 and B-44 runs had not yet produced final conclusions. Inspect all failed steps before promotion.

## Release decision

**NOT SECURITY CERTIFIED.** No critical/high vulnerability is declared fixed solely from this source review. No complete 19-feature penetration test has been performed. Preserve production `main` and hosted databases. Keep deployment, real SOS, real payments and AI inference disabled until explicit authorization and independent acceptance.
