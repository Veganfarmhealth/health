# Developer C — 29 December 2026 independent release evidence matrix

## Decision: NOT CERTIFIED / NO PRODUCTION AUTHORIZATION

Last preserved RC: `a7cf5190f0b5a135a817c837445d82f091d5999a`.
Certification engineering code snapshot: `ae6321d6b0586f96ea45e489f30fc3dc6caeaede`.
Production main: `b82d8128e0ca3fc776cfd4adc68c29f5da282e67`; do not modify.
This file is a documentation-only record and does not confer certification.

### Integrated source references
- A clinical session clearing: `f28da07e7293bd75f9b4e73385ddf198dd7da6b9`.
- A independent reliability, grievances, appeals: `a4954caee7754d997c320f770dad12280cb0f37e`.
- B emergency/evidence: `199a9a63a356b587e00b4584cb4968f965eb664a`.
- The B rescue evidence Edge module, quarantine migration, evidence UI and core evidence tests have identical Git blob hashes in certification; supplementary Phase 2 boundary test was imported.
- A clinical account UI was selectively integrated, preserving preexisting account workflow rather than replacing the whole page.
- A existing and B existing tests retained; C compatibility and reviewer-independence tests added.

### Evidence and status (as checked)
| Gate | Exact SHA and run | Status | Qualification |
|---|---|---|---|
| Preserved RC historical migration | a7cf519 / [52542158792](https://github.com/Veganfarmhealth/health/actions/runs/52542158792) | PASSED | Earlier RC, not latest certification code |
| Preserved RC local auth | a7cf519 / [52542158903](https://github.com/Veganfarmhealth/health/actions/runs/52542158903) | PASSED | Earlier RC |
| First certification local auth | c75856c / [52553798738](https://github.com/Veganfarmhealth/health/actions/runs/52553798738) | PASSED | Older code |
| First certification combined browser | c75856c / [52553798759](https://github.com/Veganfarmhealth/health/actions/runs/52553798759) | FAILED | Chromium 37 passed; WebKit receiving-clinic handover button timed out |
| First clinical integrated local auth | c2bd74f / [52554664613](https://github.com/Veganfarmhealth/health/actions/runs/52554664613) | PASSED | Older code |
| Latest C full-history/Chromium/WebKit/evidence | ae6321d / [52555370817](https://github.com/Veganfarmhealth/health/actions/runs/52555370817) | NOT YET PASSED | Exact-commit rerun required; failure diagnostics and new cross-feature checks enabled |
| Latest C Local Auth | ae6321d / [52555370781](https://github.com/Veganfarmhealth/health/actions/runs/52555370781) | NOT YET PASSED | Await exact conclusion, do not infer from old runs |
| Latest C Animal Health ID/Digital Reception | No verified exact-commit results | NOT TESTED | Re-run all required workflows |
| Storage direct download, signing, upload bypass, suspended account | `tests/local-qa/phase2-evidence-boundaries.cjs` incorporated | NOT YET PASSED | Actual disposable Storage assertions run in latest combined pipeline |
| Trust Score cross-ledger consistency | `20261229220000_a11_integrated_trust_consistency.sql` + `a11-reliability.cjs` | NOT YET PASSED | Manual updates, reversals and duplicate no-show guard |
| Independent appeal reviewer | `20261229221000_a11_independent_appeal_guard.sql` | NOT YET PASSED | Originating administrator must not adjudicate own adjustment |
| Private account, QR, clinic, browser page, 8 widths | Integrated browser suite | NOT YET PASSED | Chromium/WebKit synthetic browser assertions only |
| Hosted QA schema parity | No authorized read-only schema inventory | BLOCKED | Requires sanitized schema-only QA access; do not write hosted DB |
| Physical Android/iOS camera and QR | No device evidence | BLOCKED | Require real operators, logs, permission and replay QA |
| Active clinic/provider availability and actual rescue transfer | No real operating acceptance | BLOCKED | Simulated handover is not actual dispatch or receipt |
| Previously issued signed medical URLs | No revocation/rotation inventory | BLOCKED | No assumption that denying future signed URLs revokes existing links |
| Financial commission, payments, dispatch | No live activation authorized | BLOCKED | Must remain disabled |
| Final production release | Explicit approval not provided | BLOCKED | No merge/deployment, hosted modifications or real emergency dispatch |

### Security fixes delivered on certification branch (subject to runtime proof)
1. Shared private Trust Score calculation for the original score viewer and A-11 manual appealable ledger. Private reasons remain excluded.
2. Unique partial indexes on customer and doctor no-show events to close insert-concurrency duplicate window.
3. Appeal-review database trigger disallows the original adjusting administrator from reviewing the same customer's appeal.
4. Separate authenticated, private customer account recovery and appeal controls with JS syntax and cross-browser checks.
5. Direct Storage authorization tests for evidence upload, download and signed-URL denial.
6. WebKit receiving-clinic failure now exposes redacted UI state instead of a bare locator timeout.

### Release procedure
Follow [final-certification-runbook.md](final-certification-runbook.md). Freeze an exact SHA only after all automated gates pass, reconcile migration schema-only inventories, obtain separate physical/operational and Founder approvals, perform backup/restore rehearsal, and deploy only with explicit authorization. A failed release requires deployment halt, frontend/Edge rollback to previously approved artifacts and a reviewed forward-fix plan for SQL—not blind SQL reversal.

### Percentage-point accounting
+5 percentage points is a **target**, not a completed measurement. Count only independently verified security, integration, browser and release-engineering gates; never double-count Developer A or B feature delivery. No credited percentage is asserted without a defined platform denominator and accepted evidence.

### Continuation verification — 29 December 2026, exact-commit results
- On `ae6321d6b0586f96ea45e489f30fc3dc6caeaede`, [Local Auth run 52555370781](https://github.com/Veganfarmhealth/health/actions/runs/52555370781) **PASSED**. [Combined run 52555370817](https://github.com/Veganfarmhealth/health/actions/runs/52555370817) **FAILED** after replaying all **108/108** repository SQL migrations and passing A/B database authorization, because WebKit closed the browser/page during the 1440px attendance layout check. Evidence upload/Storage steps were skipped, not passed.
- On `51cd05f1604d55c6d095dde26302e9969348c3f6`, [Local Auth run 52557099801](https://github.com/Veganfarmhealth/health/actions/runs/52557099801) **PASSED**. [Combined run 52557099936](https://github.com/Veganfarmhealth/health/actions/runs/52557099936) **FAILED** after historical replay, authenticated database checks, and **47/47 Chromium browser assertions** passed. WebKit Trust Score, customer account and attendance checks passed, but the WebKit renderer crashed while the receiving-clinic acknowledgment button was awaited. The crash subsequently masked the original error during DOM diagnostics; evidence Storage stages did not run.
- Follow-up certification fix `fa4c97ea7bec64806d80a18060728456c1cf3bf6` preserves original handover timeout/crash diagnostics with bounded DOM interrogation. **This is diagnostic hardening, not proof that the WebKit crash or handover problem is fixed.** No exact-commit CI success is claimed for this commit.
- A clinical accountability branch `a4954ca` is wholly behind the certification branch by 79 commits in a compare, so no new A implementation needs an unreviewed merge at this checkpoint. B `veganfarm-b10-emergency-services` diverges, with one ahead commit and 73 behind; review its eight changed paths and compare against the already-integrated evidence implementation before any merge. Do not overwrite C additions.
- **Final verdict remains NOT CERTIFIED.** No production merges, hosted migrations, payments, or real dispatch authorized.


## C-15 reconciliation checkpoint (29 December 2026)

- B-11 source `069932a`: replay 52558613244 and Auth 52558613115 passed; 23 evidence runtime and 32 rescue coordination assertions verified. Selective import `45c6af41`; existing Edge, quarantine migration and browser files unchanged.
- A-12 source `d6a5543`: replay 52558559832 and Auth 52558559775 passed; 20 session and 49 caregiver assertions verified. Selective imports `8e3e595` and `b604887`. Separate integrated run 52558559752 still running at inspection.
- Residual risk: previously issued service-signed medical bearer URLs remain redeemable after caregiver revocation until expiry; new user-issued bearer URLs denied. No hosted revocation certification.
- Engineering candidate `b604887bb23bda4d3861bba25f433da5b21b648d`: Auth 52560187569 running; combined 52560187588 pending at inspection. Earlier WebKit correction combined 52558862644 cancelled; no browser pass inferred. Previous 52558001704 running. B-12 not imported pending QA.
- NOT CERTIFIED. Hosted parity, physical camera and operational acceptance remain separate gates. No production changes authorized.


## C-20 execution cycle 1 — live branch reconciliation and diagnostic QA

### Verified branch inventory (GitHub API, 29 December 2026)
| Branch | Exact HEAD | Relationship to C baseline |
|---|---|---|
| `main` | `b82d8128e0ca3fc776cfd4adc68c29f5da282e67` | Production unchanged; API reports `protected=false`; repository rulesets endpoint returned an empty list. |
| `veganfarm-clinical-development` | `f66868550dde958e536163fcaaf18715d2b200e6` | Diverged from C: 24 commits ahead, 244 behind; merge base `0732b9786399f074a51dd4db0bfa16d3dc4bd30e`. Selective review required. |
| `veganfarm-network-development` | `390e1efc6ac9ff057dcc7f014ae9779f8663981f` | C compare reports branch behind by 202 commits; no unique ahead commits at that comparison. Do not treat as latest B emergency source. |
| `veganfarm-b10-emergency-services` | `a86c7a8defc380bd305b252402d7e6c0e9f894ae` | Diverged from C: 38 ahead, 84 behind; merge base `182d79353c0449f4697b87038ed0ef9aaeb62aac`. Seventeen changed paths in compare; no blind merge. |
| `a11-b10-release-certification-final` | `e1d43a3f5de0102634b894cc132b18edbe9675c0` | Original C baseline, no push workflow run found for this exact SHA. |
| `a11-b10-integrated-rc-v1` | `a7cf5190f0b5a135a817c837445d82f091d5999a` | Preserved RC, unchanged. |
| `c20-autonomous-certification` | `873b4b858bca6f83b5d474d196db97541749e828` | New isolated C-20 diagnostic branch; derived from original C baseline. |

### Confirmed findings and engineering action
- B pricing defect: on B exact HEAD `a86c7a8`, the narrow `admin_review_pricing_entry` and `admin_moderate_pricing_report` SECURITY DEFINER RPCs replace the former partial direct-update grant. The direct table review update remains denied. The exact B run reports 30/30 pricing assertions passed. This is a verified correction for the tested admin publication path, not full Feature 08 certification.
- B-10 exact HEAD: all 102/102 historical migrations replayed; local Auth passed; 32 verified-review assertions, 37 evidence authorization/storage/session assertions and 11 Chromium evidence-browser assertions passed. The full migration workflow still FAILED because WebKit timed out waiting for the evidence upload button to become visible/enabled/stable during the click. See [run 52580918907](https://github.com/Veganfarmhealth/health/actions/runs/52580918907) and [Auth run 52580918931](https://github.com/Veganfarmhealth/health/actions/runs/52580918931).
- Diagnostic instrumentation added on C-20 only: [cc71c32366e0a0234818e20f09018213fd516bd2](https://github.com/Veganfarmhealth/health/commit/cc71c32366e0a0234818e20f09018213fd516bd2) adds WebKit selection and logs computed visibility, disabled state, geometry, offset parent and animations before the actual click. [873b4b858bca6f83b5d474d196db97541749e828](https://github.com/Veganfarmhealth/health/commit/873b4b858bca6f83b5d474d196db97541749e828) adds the C-20 branch to the disposable replay trigger and runs the same browser acceptance in Chromium and WebKit. No assertions were removed and no force-click was introduced.
- Exact-commit workflows currently observed for C-20 SHA `873b4b858bca6f83b5d474d196db97541749e828`: [52582986988 full migration replay](https://github.com/Veganfarmhealth/health/actions/runs/52582986988), [52582986978 local Auth](https://github.com/Veganfarmhealth/health/actions/runs/52582986978); and for test commit `cc71c32366e0a0234818e20f09018213fd516bd2`: [52582967772 local Auth](https://github.com/Veganfarmhealth/health/actions/runs/52582967772). These were in progress at the time of this update; no conclusion is claimed.

### Protection and release gate
GitHub branch inventory reports `protected=false` for all listed branches. The `main` protection endpoint returned HTTP 403 to the connected integration, so required status checks and administrator-level protection could not be independently inspected. Repository rulesets read returned an empty list. Treat production branch protection as UNVERIFIED / NOT DEMONSTRATED, not protected. No settings were changed. Production main, hosted database, payments and dispatch remain untouched.

### C-20 certification status
Decision remains **NOT CERTIFIED**. Feature 08 remains PARTIAL despite the tested pricing authorization fix; Features 07/15 remain PARTIAL due WebKit failure and operational gates; no feature is promoted to PASS by this cycle. The existing 19-feature matrix remains the controlling matrix.


## C-20 cycle 2 — pricing page correction and WebKit diagnostics

### Pricing UI integration defect discovered and corrected
The B branch's exact 30/30 pricing assertions exercised its administrator RPCs directly. Source inspection found the actual `pricing-admin.html` still used direct Data API `UPDATE reviewed_at` and `UPDATE pricing_reports.status` calls. Those operations conflict with the newly restricted grants and would cause the administrator page's review controls to fail. C-20 now selectively imports the two B migrations and corresponding tests, and routes the UI's approve/revoke/report review actions through the narrow SECURITY DEFINER RPCs. Commits: [7b549dd](https://github.com/Veganfarmhealth/health/commit/7b549ddca693d88dd2f68ec7eee3aa0e693e7726), [95057c0](https://github.com/Veganfarmhealth/health/commit/95057c0e27088e6af705406f4beadc52b05e81b7), [459740d](https://github.com/Veganfarmhealth/health/commit/459740dee42eda498c109871f3d789518873095c), [2731117](https://github.com/Veganfarmhealth/health/commit/2731117b5463b723dc232b55570748d4d6d4e5dc), [111528e](https://github.com/Veganfarmhealth/health/commit/111528e04a5533a8165885dac41474b9aade2d0b). C-20 CI now runs pricing arithmetic, read-only privacy checks, ACL diagnostics, the full 30-assertion pricing lifecycle test and syntax-checks the administrator page: [9480735](https://github.com/Veganfarmhealth/health/commit/948073596d95e5311ae0b593673fc1d3e343e938). This correction is not certified until the new exact-SHA workflow passes.

### WebKit diagnosis correction
On [C-20 replay run 52582986988](https://github.com/Veganfarmhealth/health/actions/runs/52582986988), the WebKit submit control was recorded as visible, enabled, not hidden, with nonzero dimensions and zero active animations. The page then closed during Playwright's `scrollIntoViewIfNeeded`, producing `Target page, context or browser has been closed`. Therefore, the evidence does not support a CSS visibility defect; it confirms a WebKit page/context/browser closure during the interaction. The root engine/test cause is not yet established. [Commit 7ab7a61](https://github.com/Veganfarmhealth/health/commit/7ab7a6115870ace5c4b710ed2846ef57ce15bfe1) adds page crash/close and browser disconnect logging, uses native scrolling, and retains a genuine Playwright click without force or weakened assertions.

### Latest exact-commit verification
- [Full disposable replay 52583793020](https://github.com/Veganfarmhealth/health/actions/runs/52583793020), SHA `7ab7a6115870ace5c4b710ed2846ef57ce15bfe1`: pending at this checkpoint.
- [Local Auth 52583793222](https://github.com/Veganfarmhealth/health/actions/runs/52583793222), same SHA: in progress at this checkpoint.
- Pricing test integration workflow configuration is included in C-20; no exact-commit pricing runtime pass is claimed yet.

**Decision remains NOT CERTIFIED.** Feature 08 remains PARTIAL until C-20's new SQL replay, ACL tests, pricing UI validation and full regression pass. Feature 07/15 remains PARTIAL until WebKit acceptance and external operational gates pass. Production remains unchanged.



## C-20 cycle 3 — 30 December 2026, current HEAD c50718b13d1d4250a0fcead454834683263ed3fc

- Production main remains b82d8128e0ca3fc776cfd4adc68c29f5da282e67 and GitHub reports protected=false. C-20 posted an authorized-admin request on release gate issue #10. No repository settings or main code were changed.
- Latest B emergency head b8e61c0209830933e36a37af9bcf6813b96e14e7 compared with C-20: core B-10 rescue evidence, Edge Function, migration, handover, grievance and B-13 trust-independence source files match; C-20 WebKit test differs only for diagnostic/CI work. Branch histories remain divergent (54 ahead / 46 behind RC); no blind merge.
- A clinical HEAD f66868550dde958e536163fcaaf18715d2b200e6: key A migrations and UI implementation pages are present on C-20. C-20 retains extra signed capability expiry and session revocation tests; caregiver revocation test also covers overlapping refresh and backend denial.
- Exact run 52593597588 at SHA 15b892411ec72e5a14848839d89af0ec2970dd50: SQL replay of 110 migrations succeeded, but overall workflow FAILED. Pricing backend 30/30 passed; pricing admin UI workflow passed administrator review actions and >500-row admin list but its final public directory test expected 502 rows when fixtures produce 501. Test fixed to 501 in commit 280eb63. B-10 evidence backend 32 assertions passed; Chromium 11 passed. WebKit was intermittent: one run completed upload and quarantine UI; a subsequent run closed during file-input inspection. C-20 switched WebKit-only input selection to a genuine File + DataTransfer on the real input, normal input/change events, real mouse click and actual private Edge upload assertion (commit fde52d1). No force click or assertion removal.
- Integrated browser failures in that run: SOS WebKit landline selector and receiving-clinic handover WebKit context closure. Added actual tel href diagnostic (commit 9d3eb07); receiving-handover remains unresolved. Queue WebKit passed, SOS Chromium passed.
- B-18 role/login enhancement selectively integrated: login.html two-option chooser, invitation RPC migration, role-specific Pro dashboard, clinic-scoped team invitation controls, B-18 browser tests and a C-20-specific workflow. Commits b707775, 4276df3, 041cadf, fe5dd1b, 2b915b1, c806cff, 252726f, c50718b. Previous B-18 run 52589244725 failed at Auth smoke before browser tests; sanitized failure details added. No B-18 pass claimed yet.
- Current exact C-20 HEAD c50718b13d1d4250a0fcead454834683263ed3fc: full replay run 52685030547 pending; B-18 role QA run 52685030532 pending. Feature 11 run 52685020327 is in progress on earlier SHA c806cff678d0e2220994fa3c09bd9d8374eeec4e, not current HEAD. Earlier current-candidate replay run 52684652221 was cancelled after subsequent commits.
- NOT CERTIFIED. No original feature promoted to PASS. Hosted parity, physical device camera/GPS, actual clinic/provider, clinical signed URL invalidation, independent security review, backup/restore and admin branch protection remain open or not tested. No production merge, hosted DB write, live payment or emergency dispatch.



### Feature 11 Digital Reception — exact component evidence
Workflow [52685020327](https://github.com/Veganfarmhealth/health/actions/runs/52685020327) passed all jobs on exact SHA c806cff678d0e2220994fa3c09bd9d8374eeec4e. Local disposable evidence: 21/21 reception authorization/UI assertions, 27/27 QR authorization/concurrency/revocation assertions, and 13/13 authenticated QR browser assertions. This includes duplicate/replay denial, eight concurrent scans with exactly one success, token rotation ordering, revoked receptionist JWT denial, responsive UI and mobile camera lifecycle simulation. Physical Android/iOS camera interoperability remains untested; Feature 11 stays PARTIAL.

### Rescue evidence security boundary
B-10 evidence workflow evidence verifies private upload into quarantine, case/owner isolation, file-signature/MIME/size rejection, duplicate idempotency, denial of unreviewed downloads, denial of direct Storage reads and signed URL minting, and denial after session/access revocation. The Edge Function explicitly disables every download pending independent malware screening and release certification. Therefore upload/quarantine and download-denial controls are tested; an authorized post-clearance download workflow is NOT IMPLEMENTED / NOT TESTED and must not be described as passed. No scanner clearance or evidence release is claimed.



### Feature 08 — exact browser acceptance evidence
Workflow [52688287397](https://github.com/Veganfarmhealth/health/actions/runs/52688287397), exact SHA 90bf6334f06c4b5763c866071cdf837d0345c920, passed all nine pricing administrator browser assertions. It verified real local administrator login, >500-row clinic price listing, restricted-RPC approval/revocation, discrepancy review/resolution and no page JS exceptions. The public pricing directory returned HTTP 200 without authentication and paginated 500+ reviewed prices. This confirms the removal of the incorrect customer auth guard from public pricing. The overall workflow remained FAILED because of unrelated WebKit/rescue-handover failures; Feature 08 remains PARTIAL pending current-head replay and full acceptance gates.


### C-20 expanded feature-sweep evidence — exact SHA 349e (30 December 2026)

The expanded disposable local QA/browser run [52688898279](https://github.com/Veganfarmhealth/health/actions/runs/52688898279) produced these successful component results before its overall failure:

| Original feature area | Exact component result |
|---|---|
| Authorization / account roles | 38 assertions passed |
| Feature 07/12 ownerless rescue identity | 36 passed |
| Feature 10 doctor dashboard | 11 passed; professional onboarding browser 50 passed; doctor schedule browser 8 passed |
| Feature 12 identity corrections | 13 passed |
| Feature 13 structured prescriptions | 18 passed; private medical storage 20 passed; file format 10 passed; quarantine authorization 11 passed; vaccination 10 passed |
| Feature 14 AI rate-limit boundary | 14 local SQL assertions passed; no AI inference or paid provider is certified |
| Feature 16 live clinic queue | 74 API assertions passed; authenticated browser 35 passed |
| Feature 17 network/provider | network auth 22 passed; provider edit privacy 59 passed; provider edit browser 16 passed; referral auth 33 passed; destination inbox 31 passed |
| Feature 19 accessibility | 114 authenticated axe scans / 259 checks passed on simulated viewports |
| Cross-feature customer-to-clinical journey | 38 passed; manual QR scan only |
| Feature 15 public SOS | 50 passed; synthetic providers only, no live dispatch |

The overall workflow remains **FAILED**, not certified. The added Feature 03 identity-review assertion was over-strict: it required the entire pending case queue to contain exactly one item, even though earlier test suites had created independent cases. The test is corrected to locate the specific second synthetic application by its application ID. The B09 professional-verification browser test was also mistakenly placed in the API-only step before Playwright was installed; it has been moved to the browser step. Commits: [0e0dbbc](https://github.com/Veganfarmhealth/health/commit/0e0dbbc21229d1efce65d7cfe4da3383cadc950b) and [e2a1492](https://github.com/Veganfarmhealth/health/commit/e2a1492d155055bce9b153a79994991e2bd4b64e).

Browser findings on this exact SHA: A11/B10 integrated Chromium passed 47 assertions. WebKit completed the Trust Score, customer care and attendance responsive checks, then its page/context closed during the receiving-clinic handover status wait. The independent B10 evidence WebKit test also closed during the post-upload verification. The SOS test passed its first invocation; a later invocation found stale synthetic rows from the earlier run and failed a global phone-link count. Latest C-20 changes scope SOS assertions to the unique fixture and add explicit WebKit closure diagnostics; these changes require a fresh run before any promotion.
