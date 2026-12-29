# B-08 Integrated Platform Development Plan

Baseline: `390e1efc6ac9ff057dcc7f014ae9779f8663981f` (B-05/B-07 exact-commit QA checkpoint).

This branch is intentionally isolated from `main`, `veganfarm-network-development`, and `veganfarm-integration-qa`. It does not deploy or apply hosted migrations.

## Workstream A — Customer support and privacy

### A1. Private support attachments
- Use a dedicated non-public Storage bucket, not the medical-document bucket.
- Maximum 5 MiB per file; allow only PDF, JPEG and PNG after actual file-signature validation.
- Bind every object to one support ticket and its owner; path is generated server-side from ticket/owner/object UUIDs, never user-supplied.
- Enforce owner and active-account checks on every upload, read and delete. Administrator reads require current server-side support-admin authorization and ticket scope.
- Store minimal metadata (opaque object path, MIME, byte size, safe display name, checksum, timestamp); do not store public URLs.
- Do not use long-lived signed URLs. Prefer authenticated Storage download with RLS; if a signed URL is unavoidable, keep its TTL minimal and explicitly document that already-issued bearer URLs cannot be revoked.
- No executable, archive, HTML, SVG, Office macro, or arbitrary MIME uploads. Do not imply malware scanning; quarantine until a real scanner integration exists.
- Add browser tests for owner upload/read/delete, foreign-owner denial, inactive account denial, administrator authorization, size/type/signature rejection, duplicate requests and session changes.

### A2. Privacy data access/export
- Define the exact export inventory and legal/retention exclusions before implementing export.
- Reauthenticate for sensitive export, generate a short-lived private artifact, audit request and download separately, prevent cross-account access, and expire/delete export artifacts.
- Never export passwords, access/refresh tokens, secrets, or unrelated third-party data. Medical data needs its own explicitly authorized export scope.
- Test real owner access, another-user denial, administrator boundary, expiry, reauthentication, audit integrity and empty/partial datasets.

### A3. Actual account deletion
- Do not equate a request, approval or UI message with deletion.
- Implement a staged deletion workflow: fresh reauthentication, explicit confirmation, retention/legal-hold check, dependency inventory, idempotent execution, session/token revocation, storage cleanup, audit receipt and independently verifiable completion.
- Preserve records that must legally/clinically be retained, with documented access restrictions and retention windows. Never cascade-delete clinical evidence blindly.
- Require a dry-run dependency report and explicit independent review before any irreversible production operation.
- Do not run deletion against hosted users during development QA.

## Workstream B — Healthcare Network

### B1. Professional onboarding completion
- Reconcile the existing application state machine with the correction-review UI and SQL constraints.
- Separate identity evidence review, registration verification, clinic verification, membership/role assignment and public directory publication.
- An approved application alone must not grant clinical access or publish a clinic.
- Add re-submission/correction history, independent reviewer audit, conflict-of-interest denial, and clear applicant-facing state.
- Test actual administrator roles, self-review denial, duplicate registration review, revoked clinic access and cross-account isolation.

### B2. Emergency and clinic network
- Preserve the existing emergency page and its public-access/location permission behavior.
- Improve verified-clinic search, stale directory handling, availability labeling, route/phone fallbacks and graceful network failure.
- Do not display a clinic as open/available without current evidence. Never fabricate ambulance or emergency availability.
- Add location-denial, offline, stale-result, no-results and mobile browser tests.

### B3. Multilingual synchronization
- Extend explicit translations across account, onboarding, professional, clinic, queue and emergency user interfaces.
- Synchronize only the language preference (not patient records) across authenticated devices using a user-scoped preference with safe local fallback.
- Never machine-translate medical records, diagnoses, consent text, legal notices or user-entered content without a reviewed translation workflow.
- Test English, Hindi, Marathi and Gujarati, persistence across sessions/devices, missing-key fallback, RTL readiness only if later added, and responsive layouts.

### B4. Cross-feature regression
- One exact-commit suite must cover Auth, account state, professional onboarding, emergency public paths, clinic search, appointment lifecycle, queue, private Storage, support and privacy.
- Exercise real disposable local Supabase users/tokens and Chromium. Do not use mocked success responses as acceptance.
- Include cross-user isolation, suspended-account checks, admin self-review denial, token/session changes, mobile viewport and offline/network-failure coverage.

## Release gates
1. Preserve the B-07 baseline and all passing evidence.
2. Keep every new migration additive and replay it from an empty disposable database.
3. Run targeted QA and the full integrated QA against the exact commit.
4. Review SQL grants/RLS, Storage policies, signed-URL lifetime, edge-function secrets and account deletion dependencies independently.
5. Do not modify `main`, apply hosted migrations, merge or deploy until the integration owner approves exact-commit evidence and rollback.
