# Feature 10 — Stage 6A security validation (19 December 2026)

## Scope
Repository: `Veganfarmhealth/health`; Supabase project: `fkktmbffvwyhgcbppwtv`.

## Critical views
The security advisor now reports **zero critical findings** after:
- `20261219155651_directory_invoker_security.sql`: `vetnow_directory`, `smart_directory` set to `security_invoker=true`.
- `20261219160314_secure_public_directory_projections.sql`: `vetnow_available`, `public_capabilities` set to `security_invoker=true`, using narrowly scoped projections in `health_private`.

The internal `health_private.public_available_slot_rows()` function exposes only public slot identifiers, clinic identifiers, times and update timestamps. It checks published public clinics, open future slots and the count of active reservations against capacity. It does **not** expose appointment owner IDs, animal details or reasons.

The internal `health_private.public_capability_rows()` function exposes only clinic identifier, capability and public verification status, filtered through `public_clinics`. It does **not** expose review notes, reviewer identifiers or evidence paths.

Both helpers are `SECURITY DEFINER` with an empty `search_path`. `EXECUTE` is restricted to `anon` and `authenticated`, `PUBLIC` execution is revoked, and `anon` has no direct schema usage of `health_private`. No public `SELECT` grant was added to `appointment_requests` or `clinic_capabilities`.

## Database tests performed
- Rollback-only public clinic/capability/slot fixture: anonymous `vetnow_available`, `public_capabilities`, and `smart_directory` returned the expected published records.
- An unpublished clinic's capability and directory listing remained invisible.
- A capacity-one slot became unavailable in the anonymous directory after an authenticated customer booked it.
- Anonymous direct access to private patient and capability tables was denied (pre-migration compatibility fixture).
- Customer-owned reschedule requests and withdrawals passed; other-account withdrawal was denied.
- Existing Stage 6 appointment, team, review, pricing and capacity database tests previously passed.
- All temporary test users, clinics, slots and appointments were rolled back and fixture cleanup was checked.

## Remaining security advisor warnings
1. Five `SECURITY DEFINER` appointment functions: `cancel_own_appointment`, `clinic_appointment_action`, `request_appointment_reschedule`, `review_appointment_reschedule`, and `withdraw_appointment_reschedule`. All five have an explicitly empty search path; anonymous `EXECUTE` is denied and authenticated `EXECUTE` is granted. The live function bodies include owner or clinic-scoped authorization checks. Previous rollback-only tests covered confirmation, rescheduling, unauthorized actions and cancellation. The warning by itself does not establish a vulnerability. Keep under security review.
2. Leaked-password protection disabled: Supabase documentation states that leaked-password protection requires a Pro plan or above. The connected database tools do not provide an Auth configuration update. Enabling this feature remains an account-administrator action, subject to plan and cost approval.

## Certification blockers
- Real authenticated Google/email browser login, sign-out, notifications, settings, role-revocation and mobile workflows not end-to-end verified.
- The warnings above remain in the advisor.
- Zero critical advisor findings is not a full production security certificate.

Preserve the ₹0 booking advance, ₹0 platform fee and ₹0 platform commission. Never publish private patient, clinic verification evidence or administrator-only notes.
