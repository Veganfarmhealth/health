# VEGANFARM HEALTH — Release Certification Phase 2

Passing reference: `c01af0059e061443800d37d12c93f3cb3bb5c9c6` ([Auth](https://github.com/Veganfarmhealth/health/actions/runs/52539023705), [historical migration + Chromium](https://github.com/Veganfarmhealth/health/actions/runs/52539023683)).
Independent Phase 2 source snapshot: `c026b1874cd210ea3f43432eb0dfb522a2760e10` (3 commits after passing reference).
Production main remains `b82d8128e0ca3fc776cfd4adc68c29f5da282e67`.
Clinical Acceptance [Issue #10](https://github.com/Veganfarmhealth/health/issues/10) remains OPEN. Release status: NOT CERTIFIED.

| Acceptance gate | Evidence | Decision |
| --- | --- | --- |
| Integrated disposable migration/Auth/Chromium | Old passing reference `c01af005` | PASSED ON REFERENCE ONLY |
| Current quarantined evidence SQL/Edge code | Newer `c026b187` changes | NOT CERTIFIED; exact Phase 2 run required |
| Rescue evidence direct read/upload/signing isolation | `tests/local-qa/phase2-evidence-boundaries.cjs` authenticates disposable users, creates case + real Storage object | QA PENDING until exact Phase 2 workflow succeeds |
| Production Edge deployment / byte inspection / malware scanning | No hosted activation authorized | BLOCKED; quarantine download disabled |
| Previously issued signed medical-document URLs | Supabase Storage bearer URL can remain usable until expiry | BLOCKED: inventory old URLs and agree expiry/rotation/invalidating strategy |
| Current GoTrue sessions / stale JWT | Existing A-06 tests verify logout/restriction | PREVIOUSLY PASSED; repeat at exact release commit |
| Hosted QA schema compatibility | Local synthetic foundation only | BLOCKED: read-only authorized hosted QA schema inventory; never production writes |
| Physical Android/iOS camera QR | Simulated Chromium QR browser checks | BLOCKED: real supported devices and permissions |
| Customer/doctor/reception/medical-history lifecycle | Existing synthetic integrated workflows | RECHECK exact certified release commit |
| Professional/clinic/staff/caregiver revocation | Existing QA, not physical acceptance | RECHECK exact release commit |
| Receiving clinic handover / provider operations | Synthetic authenticated handover | BLOCKED: real clinic operational approval and verified availability |
| Chromium/WebKit/phone accessibility/performance | Chromium RC passed | WebKit and physical devices remain BLOCKED |
| Production release | No release authorization | BLOCKED; main untouched |

No green test is proof of live ambulance dispatch, medical care, real provider availability or prior signed URL revocation.
The Phase 2 branch is an isolated certification development branch; do not merge/deploy it without explicit production authorization.

### Evidence collection for each gate

Record the exact full commit SHA, run and job IDs, test fixture, reviewer, date, browser/OS/device, screenshots or audit artifacts where appropriate, and a distinct PASSED / FAILED / BLOCKED / NOT TESTED result. Historical migrations must execute solely on disposable Supabase. Real hosted schema comparisons require separate, explicitly authorized read-only access.

### Storage security restriction

No browser Storage policies exist for `vfh-rescue-evidence-private`. The trusted Edge workflow quarantines uploaded evidence, and downloads remain disabled until clearance and operational certification. Service-role credentials must never be placed in a browser. Disabling signed URL issuance does not revoke already-minted bearer links.
