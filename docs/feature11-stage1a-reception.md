# Feature 11 — Digital Reception (Stage 1A, isolated QA)

**Status:** Implemented on an independent QA branch; production and Feature 10 PR #2 unchanged. **Do not mark Feature 11 completed or merge before review.**

## Implemented

- `professional-reception.html`: responsive, authenticated professional page with clinic-only selection, appointment-reference lookup, confirmed-appointment eligibility and arrival check-in.
- `pro.html`: adds navigation to the clinic-scoped reception page.
- `supabase/migrations/20261220130000_reception_checkin_stage1.sql`: one immutable reception record per appointment, staff-only check-in RPC and audit trail.
- `tests/local-qa/reception-checkin.cjs`: genuine local Supabase users and RLS checks, appointment status checks, idempotency, cross-clinic protections, customer read isolation, revoke-and-retry, and Chromium mobile behavior.
- `.github/workflows/feature11-reception-qa.yml`: independent, isolated Supabase test job with no production keys or paid services.

## Security design

The appointment ID is an opaque identifier used solely for staff lookup; no public URL contains patient records. Clinic staff must have live `health_private.can_operate(clinic_id,'appointment')` access. The database RPC locks the appointment row, accepts only `confirmed` appointments within 6 hours before or 24 hours after the scheduled visit, and inserts at most one check-in row. It records a minimal `checked_in` appointment event with actor/time but no reason/symptom text. RLS permits the owning customer or assigned staff to read their own check-in; anonymous users cannot read or write; direct client writes are prohibited. Authorization and role revocation are enforced in the database, not just in the browser.

The product remains ₹0 platform booking fee, no advance or platform commission, with treatment paid to the clinic.

## Acceptance still pending

- QR generation, scanning and clinic/doctor QR identity verification are **not yet implemented**. Stage 1A is manual appointment-reference verification only.
- Walk-in registration, no-appointment identity verification, full reception workflow integration, patient permissions, deployment compatibility and mobile accessibility review remain open.
- Test run must pass independently and be reviewed before any merge or hosted database migration.
- The still-open Feature 10 hosted authentication acceptance and PR #2 release gates remain unaffected.
- **Overall certified progress remains 9/19 (47.4%).** Feature 11 is *in development*, not complete.

## Test evidence

GitHub Actions [#50599130081](https://github.com/Veganfarmhealth/health/actions/runs/50599130081) **completed successfully**. The `local-reception` job passed the complete isolated schema replay, the Feature 11 reception migration, Chromium installation, **21/21 actual local-Supabase authorization/browser assertions**, and local service cleanup.

Verified checks include: unauthorized customer/anonymous role restrictions, foreign clinic denial, wrong-clinic identifier refusal, unconfirmed/out-of-window check-in rejection, successful assigned-staff check-in, idempotent duplicate check-in, exactly one check-in event, private row reads, direct write prohibition, authorized admin check-in, mobile receptionist lookup and no horizontal overflow, immediate RPC denial after revocation, loss of reception UI after revocation and unassigned-account browser denial.

These tests do not imply QR generation, camera scanning, walk-in registration, production database migration, hosted sign-in, final acceptance or Feature 11 completion. The QA branch contains only synthetic test fixtures; production records and paid services remain unchanged.


## Stage 1B — appointment QR implementation (20 December 2026)

Stage 1B adds:
- `appointment-qr.html`, with a signed-in appointment owner's 10-minute random arrival QR and manual code fallback.
- `professional-reception.html`, with optional QR camera scanning, manual code entry, and staff-only QR redemption.
- `supabase/migrations/20261220143000_reception_qr_stage1b.sql`, with an owner-only issuance RPC, hash-only token storage, strict expiry, rotation and one-time redemption. No customer details are embedded in the QR.
- Customer booking card navigation to the QR page.
- Isolated `tests/local-qa/reception-qr.cjs` and browser acceptance `tests/local-qa/reception-qr-browser.cjs`.

### Verified security run
GitHub Actions [#50599687662](https://github.com/Veganfarmhealth/health/actions/runs/50599687662) passed:
- **21/21** existing reception assertions, plus **19/19** new QR API security assertions, total **40/40**.
- Cases include unrelated owners, forged tokens, cross-clinic access, token rotation, replay denial, legitimate reception check-in and immediate revocation of professional permissions.
- A **separate** browser journey for customer QR rendering and receptionist manual reception has been added; verify its own successful CI run before marking UI acceptance complete.

**Still not implemented:** walk-in registration, final camera/device compatibility acceptance and hosted release. PR remains draft and unmerged.