# B-40 security audit — live checkpoint

**Repository:** `Veganfarmhealth/health`  
**Branch:** `veganfarm-b40-security-hardening`  
**Initial baseline:** `816a7a690a4b3234d9e0293235a5aeada25d8b08`  
**Latest exact-commit security regression:** `0ec09a9f4efa9a2c9c8cea288556bb5fec386d66`  
**Scope:** isolated source and migration review; no hosted writes, production deploys, live emergency dispatch, or payments.

## Current decision

**NOT SECURITY CERTIFIED.** This is an engineering checkpoint, not a penetration-test certificate. A source review does not prove deployed configuration, provider identity, real-device behavior, or production controls.

## Ten highest-risk review areas

| Priority | Area | Why it matters | Evidence reviewed | Status |
|---:|---|---|---|---|
| 1 | Authentication, session revocation and account enforcement | Old JWTs, suspended professionals, stale sessions and callback misuse can cross role boundaries | `health_account_usable()`, session storage gate, account-enforcement RPC and session tests | B-40 session-revocation trigger and fresh-login regression passed exact-SHA local Auth + full B-40 QA; callback/redirect matrix remains open |
| 2 | Medical records and private Storage | Cross-customer medical disclosure has high impact | Private buckets, owner mapping, clinic/caregiver grants, quarantine, signed-URL denial tests | Local synthetic Storage and session regressions passed; no production Storage certification |
| 3 | Edge request-body resource exhaustion (rescue, support and assistant) | Unbounded multipart/JSON buffering can exhaust Edge memory before file/payload validation | All three Edge Functions and existing upload/quota RPCs | Bounded-stream corrections and lazy cancellation regressions passed exact-SHA Edge and cross-feature QA |
| 4 | SECURITY DEFINER RPC and RLS | Function ownership, search path, EXECUTE grants or missing actor checks can bypass table policies | Emergency, handover, pricing, QR and enforcement migrations sampled | Partial review; exhaustive function inventory pending |
| 5 | Emergency coordination and rescue evidence | Unauthorized assignment, status changes or cross-case evidence access could misdirect responders | B-10 emergency, handover, grievance and evidence migrations | Partial review; adversarial matrix pending |
| 6 | Pricing and financial records | Unauthorized approval or post-approval mutation could misrepresent clinic charges | Admin review RPC, column grants, report audit trigger | Partial review; settlement/payment scope not fully reviewed |
| 7 | Appointment, QR and digital queue | Replay, duplicate bookings, cross-clinic operations and races affect care access | Appointment transitions, clinical QR, atomic queue RPCs | Partial review; race and replay suite expansion pending |
| 8 | Professional onboarding and administrative separation | Self-assigned roles, stale clinic memberships or weak suspension boundaries | Activation gates, identity review, staff invitation and enforcement migrations | Partial review; all-role negative tests pending |
| 9 | Browser/API perimeter | XSS, unsafe redirects, CSRF, CORS and missing security headers can expose user sessions or data | Auth callback, auth guard, three Edge functions, local Supabase config | Not yet fully reviewed |
| 10 | Dependencies, secrets, audit and recovery | Vulnerable packages, leaked credentials, mutable audit trails or failed restores undermine the controls above | Existing release-readiness notes and repository manifest inventory | Dependency/secret scan and backup/restore rehearsal pending |

## Confirmed finding — multipart upload body is not bounded before parsing

**Severity:** Medium (resource-exhaustion / availability risk).  
**Affected components:** `supabase/functions/rescue-evidence/index.ts` and `supabase/functions/support-attachments/index.ts`.

**Threat:** A caller can omit or understate `Content-Length` and stream a multipart body larger than the intended 5 MiB file cap. The previous code checked the optional declared length, then called `request.formData()` before checking the actual uploaded file size. Thus the 5 MiB file check did not bound the full request body that the Edge runtime buffered and parsed.

**Expected decision:** Reject a multipart request whose actual streamed body exceeds 5 MiB plus a bounded 64 KiB multipart allowance, before parsing fields or creating a reservation.

**Correction committed on B-40:** Added `boundedFormData()` to both upload Edge functions and `boundedText()` to the veterinary assistant. Each counts actual streamed bytes, cancels once the hard limit is crossed, and only then parses multipart or decodes JSON. Oversize requests return HTTP 413; malformed multipart/UTF-8 returns HTTP 400. The assistant remains inference-disabled.

**Regression committed on B-40:** Added lazy chunked-stream tests without `Content-Length` for rescue evidence, support attachments and the veterinary assistant. The tests require HTTP 413 and verify that upload requests do not create reservations; they also check that the client stream is cancelled before the full 8 MiB is sent. Existing valid upload, authorization, quarantine and cross-account tests remain in place.

**Status:** Exact-SHA B-40 workflow #53110119322 passed on `0ec09a9f4efa9a2c9c8cea288556bb5fec386d66`; bounded-reader unit, support upload and rescue evidence regressions passed. This validates the local disposable test scope, not a production Edge deployment or malware scanning service.

## Confirmed finding — reinstatement must not revive pre-suspension sessions

**Severity:** High (stale authenticated session could regain access after an account restriction is lifted).  
**Affected component:** `public.health_account_enforcements`, GoTrue `auth.sessions`, private Storage and authenticated RLS boundaries.

**Threat:** The existing account-enforcement predicate denied a suspended account, but the enforcement decision did not delete its active GoTrue sessions. If an administrator later restored the account to active, an old unexpired access token whose `auth.sessions` row remained present could become usable again without fresh authentication.

**Expected decision:** Suspension/permanent ban must revoke every existing GoTrue session. Reinstatement changes account status only; it must not recreate old sessions or refresh tokens. The user must authenticate again.

**Correction committed on B-40:** Added `20270101090000_b40_revoke_sessions_on_enforcement.sql`. An AFTER INSERT/UPDATE trigger deletes all `auth.sessions` rows on every enforcement status transition, including reinstatement. This revokes sessions created before or during suspension and invalidates their refresh-token lifecycle. Restoring status to active does not recreate a session.

**Regression committed on B-40:** Updated `clinical-a-live-session-boundaries.cjs` to exercise suspension and reinstatement through the real administrator RPC using synthetic local users. It checks old JWT denial, refresh-token denial, login during suspension being denied, sessions and refresh tokens created during suspension being revoked on reinstatement, fresh password authentication restoring authorized access, and another account remaining unaffected.

**Status:** Migration and regression passed exact-SHA full-history replay, real GoTrue Auth, private Storage, and fresh-login tests in B-40 workflow #53110119322. Hosted production enforcement remains unverified.

## Feature-by-feature security matrix

The roadmap names below match `docs/feature-roadmap.md`. “Existing evidence” means a relevant test or source area exists; it does not mean B-40 independently passed it.

| Feature | Main security threats | Existing evidence inspected | B-40 audit state |
|---|---|---|---|
| 01 Customer authentication | OTP/PKCE, refresh, logout, redirect, role escalation, suspended JWT | Auth smoke/recovery, authorization and session-boundary tests | Partial; callback and refresh adversarial tests open |
| 02 Doctor and clinic administration | Admin impersonation, clinic CRUD, staff privilege escalation, cross-clinic access | Admin/RLS and professional staff migrations | Partial; full role matrix open |
| 03 Veganfarm Trust Passport | Identity evidence exposure, forged verification, appeal abuse | Identity review and account enforcement migrations | Partial; evidence lifecycle open |
| 04 Advanced GPS and nearby search | Location overexposure, IDOR, query abuse, unsafe redirects | Public directory and location-related source | Not fully reviewed |
| 05 VetNow live availability | Slot manipulation, unauthorized schedule writes, race conditions | Doctor schedule/leave and appointment tests | 80 local queue assertions passed, including concurrent call-next, cross-clinic priority denial and suspended-receptionist denial; hosted Realtime open |
| 06 Smart Hospital Matching | Unverified provider manipulation, hidden/private fields, stale availability | Provider verification and directory source | Partial; public projection and role coverage open |
| 07 Advanced Street Animal Rescue Mode | Rescue identity reassignment, evidence leakage, unauthorized case actions | Rescue ownership and B-10 coordination tests | Partial; full adversarial case matrix open |
| 08 Transparent Treatment Pricing | Draft publication, unauthorized approval, post-approval changes, audit tampering | Pricing review RPC and report audit migration | Partial; settlement arithmetic and tamper tests open |
| 09 Smart Appointment Booking | IDOR, duplicate/replay, reschedule races, unauthorized status changes | Appointment transition and authorization tests | Partial; concurrency and role acceptance open |
| 10 Health Pro doctor portal | Self-verification, stale staff access, clinic reassignment, suspension bypass | Professional activation, verification, invitations and schedule tests | B-18 Chromium/WebKit role tests and professional invitation/verification regressions passed locally; hosted onboarding remains open |
| 11 Doctor QR and Digital Reception | QR replay/expiry, token disclosure, duplicate check-in, receptionist overreach | Reception QR and browser tests | 27 QR assertions passed; physical camera and exhaustive hosted replay tests remain open |
| 12 Universal Animal Health ID | IDOR, identity tampering, caregiver privilege, photo leakage | Animal identity, caregiver grants and photo tests | Partial; ownerless/caregiver matrix open |
| 13 Medical Records and Recovery Tracker | Cross-owner disclosure, unsafe files, signed URL leakage, revoked grants | Private Storage, medical sharing, quarantine and recovery tests | Private Storage, caregiver, clinic-sharing, quarantine and bounded upload tests passed locally; hosted/scanner gates remain open |
| 14 AI Health and Voice Assistant | Patient-data logging, prompt injection, unsafe diagnosis, inference abuse | Disabled-by-default assistant Edge boundary and adapter tests | Partial; inference remains disabled; clinical safety review open |
| 15 Veganfarm SOS | Unauthorized SOS, provider spoofing, location exposure, escalation abuse | Emergency coordination and SOS tests | Partial; no live dispatch; adversarial tests open |
| 16 Live Digital Queue | Cross-clinic reads, call-next races, priority abuse, QR replay | Atomic call-next RPC and queue tests | Partial; concurrency and realtime subscriber isolation open |
| 17 Advanced Healthcare Network | Fake provider, referral leakage, affiliation abuse, review manipulation | Provider verification, referral and privacy migrations | Partial; complete provider lifecycle review open |
| 18 Security and Launch | RLS/function bypass, dependency and secret exposure, insecure headers, backup failure | Security release-readiness checklist and this B-40 audit | Active; not certified |
| 19 Premium 3D Graphics and Visual Experience | DOM XSS, unsafe external media, third-party scripts, CSP and performance | Browser regression and accessibility suites | Partial; CSP/header and external asset inventory open |

## Cross-cutting review register

| Control | Current evidence | Remaining work |
|---|---|---|
| RLS and column grants | Sensitive tables commonly use explicit revoke/grant and RLS; selected policies inspected | Exhaustively enumerate all sensitive tables, views, policies and column grants |
| SECURITY DEFINER | Sampled functions use empty search path and explicit schemas | Enumerate every function, owner, EXECUTE grant, dynamic SQL and actor check |
| Edge authentication | Rescue/support functions verify caller and call permission RPC using caller JWT | Test revoked sessions, suspended accounts, replay and rate limits against each function |
| File validation | Actual PDF/PNG/JPEG signature checks and quarantine states exist | Confirm bounded request streams in CI; independent malware scanner not yet certified |
| CORS and security headers | Explicit origin allowlists and no-store/nosniff headers in Edge functions | Inspect all HTML response headers, CSP, HSTS, referrer policy and frame policy |
| Dependencies | Supabase JS pinned in Edge imports; Playwright pinned in workflows | Run package advisory review and verify lockfile reproducibility |
| Secrets | No secret values intentionally added by B-40 | Run authorized repository secret scanning; inspect CI logs/artifacts and rotate if needed |
| Audit integrity | Private audit tables and trigger/RPC-based records exist | Verify no user mutation path and test tamper resistance |
| Backup/recovery | Release-readiness checklist specifies restore rehearsal | No backup or restore rehearsal verified by B-40 |
| Download revocation | Authenticated Storage and signed URL restrictions are present | Previously downloaded bytes and still-valid bearer URLs cannot be remotely recalled; document expiry and residual risk |

## Exact-SHA verification rule

The B-40 Edge regression must run on the exact commit containing all three Edge fixes/tests and `.github/workflows/b40-security-qa.yml`. A workflow on an earlier SHA does not certify later changes. Failed steps must be inspected and the root cause fixed without weakening assertions.

## Release gates

- [ ] No unresolved critical vulnerabilities.
- [ ] No unresolved high vulnerabilities.
- [x] B-40 Edge upload regression passes on exact SHA (local disposable environment).
- [ ] Exhaustive RLS and SECURITY DEFINER inventory completed.
- [x] Authentication logout, suspension, reinstatement and fresh-login regression passes locally; callback/redirect matrix remains open.
- [x] Medical, rescue and support Storage isolation regression passes locally; hosted Storage acceptance remains open.
- [x] Emergency, pricing, queue/QR and professional-role negative tests pass locally; live service and hosted acceptance remain open.
- [ ] Dependency and secret exposure reviews completed.
- [ ] Browser security headers and CSP reviewed.
- [ ] Backup/restore and rollback rehearsal independently evidenced.
- [ ] Developer C independently accepts all security evidence.

**Current release decision: NO-GO / NOT CERTIFIED.** No claim of absolute security is made.


## B-40 exact-commit regression evidence — 1 January 2027

**Tested branch:** `veganfarm-b40-security-hardening`  
**Exact source SHA:** `0ec09a9f4efa9a2c9c8cea288556bb5fec386d66`  
**Full security workflow:** [#53110119322 — SUCCESS](https://github.com/Veganfarmhealth/health/actions/runs/53110119322)  
**Local Auth workflow:** [#53110119327 — SUCCESS](https://github.com/Veganfarmhealth/health/actions/runs/53110119327)

Both workflows tested the exact same SHA. The full security workflow replayed the complete repository migration chain on disposable local Supabase, served only the repository's local Edge Functions, used synthetic identities/files, and completed Chromium and WebKit role acceptance.

Verified suite summaries from the workflow logs:

- Shared bounded request-reader unit regression: **6 assertions passed**.
- Support private Storage: **29 assertions passed**, including chunked multipart rejection, no reservation on oversized body, quarantine, cross-ticket denial, signed-URL denial, suspended-session denial and authorized synthetic cleared-file download.
- Rescue evidence: **39 assertions passed**, no download release or hosted operations.
- Veterinary assistant stream boundary: **3 assertions passed**; inference remained disabled.
- Account enforcement: **36 assertions passed**.
- Medical caregiver attachment access: **43 assertions passed**.
- Clinic medical sharing: **28 assertions passed**.
- Rescue coordination: **32 assertions passed**; no actual dispatch.
- Rescue handover stage: **26 assertions passed**.
- Pricing discrepancy: **30 assertions passed**; disposable data only.
- Digital queue: **80 assertions passed**, including customer and cross-clinic priority escalation denial, suspension of an assigned receptionist, denial of queue-priority mutation and call-next through SECURITY DEFINER RPCs using the old JWT, and concurrent atomic call-next.
- QR reception: **27 assertions passed**.
- Professional invitations: **37 assertions passed**.
- Trust Score / emergency independence: **7 assertions passed**.
- Cross-feature authenticated authorization: **38 assertions passed**.
- Session revocation and signed-URL denial: **30 assertions passed**. Previously downloaded bytes and pre-existing bearer URL capabilities remain outside remote revocation guarantees.
- B-18 login/role browser acceptance: **37 Chromium + 37 WebKit assertions passed**.
- Professional verification: **24 assertions passed**.

### Corrected test expectation

The first B-40 run on `c6108af46bf8f40cac2ba847af9184635ea6a462` failed because the session test expected a newly authenticated restored owner to download an unscanned medical upload. The underlying quarantine rule correctly denied that download. The test was corrected to assert that fresh authentication restores access to the authorized recovery photo while the medical upload remains quarantined. No quarantine or access control was relaxed. The corrected test passed on the exact SHA above.

### Queue authorization hardening coverage

The queue suite now verifies that a customer and a receptionist from another clinic cannot promote the queue entry to emergency priority. It also verifies that a suspended receptionist's old JWT cannot change emergency priority or invoke call-next, then restores the synthetic account and authenticates a fresh session for subsequent authorized tests. These are local regression results; the clinical governance question of which own-clinic staff may flag an emergency remains a product/clinical policy decision and is not changed by this patch.

### Exact-run limitation

The successful CI runs prove the checked-in source against disposable local Supabase and local Edge Functions. They do not prove hosted production configuration, real malware scanning, physical camera behavior, external provider identity, actual emergency dispatch, payment processing, full dependency/secret scanning, deployed response headers, backup/restore or independent Developer C certification.
