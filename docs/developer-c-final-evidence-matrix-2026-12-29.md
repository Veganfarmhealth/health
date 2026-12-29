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
