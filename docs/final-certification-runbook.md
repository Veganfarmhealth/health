# Final release certification — NOT AUTHORIZED FOR DEPLOYMENT

Preserved RC: a7cf5190f0b5a135a817c837445d82f091d5999a (replay 52542158792 and Auth 52542158903 passed).
Production baseline: b82d8128e0ca3fc776cfd4adc68c29f5da282e67.
Certification browser change: c75856c5302c31816388b737c8680bb08179be79.
Phase 2 evidence: 0404fd63e2d5ec6ea48377c1537aca27713ff0f9; retain its evidence ledger separately.
New clinical and financial branch snapshots require reconciliation before acceptance.

| Gate | Status |
|---|---|
| RC migration replay and Auth | PASSED on preserved RC only |
| Exact final candidate replay, Auth, Chromium, WebKit | NOT TESTED until successful exact SHA runs |
| Animal ID, digital reception, full platform | NOT TESTED on final candidate |
| Quarantine, RLS, revoked sessions, cross-account reads | Recheck exact candidate |
| Hosted QA schema parity | BLOCKED until authorized QA endpoint and read-only schema inventory |
| Physical Android/iOS camera | BLOCKED pending device operator |
| Clinic/provider operations | BLOCKED pending operational acceptance |
| Payments and dispatch | DISABLED required; verify exact candidate |
| Production release | BLOCKED pending explicit authorization |

## Migration compatibility
Obtain authorized QA project identity; use read-only transaction and schema-only inventory, never patient rows. Compare migration versions, columns/types/defaults, constraints, indexes, function signatures and definitions, grants, RLS policies, triggers, Storage policies and Edge versions against disposable replay. Flag duplicate migration versions and missing historical foundation. Never apply migrations to establish parity. Record sanitized diff and reviewer.

## Physical acceptance
On actual Android Chrome and iOS Safari, record device/OS/browser and exact candidate SHA. With synthetic animals and appointments, test camera permission grant/denial, valid QR, expired/replayed QR, wrong clinic, manual fallback, session logout and network loss. Verify no duplicate check-in and no disclosure of unrelated records. Capture redacted evidence and operator signoff.
Clinic and rescue operators must independently verify current credentials and availability, accept/decline a synthetic handover, test revocation and fallback contact. No real dispatch or medical intervention is required for rehearsal. Verify quarantine cannot be downloaded or signed by customers; obtain separate malware scanning and operational clearance.

## Deployment (only after authorization)
Freeze SHA and evidence; confirm all required exact-commit gates and human approvals. Verify backup and restore rehearsal, migration ordering and compatibility, disabled financial and dispatch flags, Edge configuration and secret isolation. Obtain explicit approval for each hosted change. Deploy only approved SHA, migrations and Edge versions in dependency order. Check anonymous pages, login, role boundaries, appointments, QR, consent, rescue and support with approved synthetic accounts. Inspect sanitized errors and latency. Stop on unauthorized access, data loss, failed migration or payment activation.

## Rollback
Stop rollout; disable affected feature entry points and revoke compromised sessions if authorized. Restore prior approved frontend/Edge versions; do not blindly reverse SQL or restore a database over new user writes. Use reviewed forward fix or rehearsed backup recovery with explicit approval and reconciliation of intervening records. Record incident, affected SHA and verification results.

## Evidence
For each gate record full SHA, run/job ID, date, fixture, browser/device, reviewer, result PASSED/FAILED/BLOCKED/NOT TESTED and redacted artifacts. Do not count A/B feature implementation as C contribution. No percentage completion claim without agreed weighted denominator.
