# Veganfarm Health — production certification checklist (Features 01–09)

A successful GitHub Pages deploy does not certify booking logic, clinical suitability, security or mobile experience. Do not publish fake clinics for testing; use disposable staging fixtures and roll them back.

## Previous features

- [ ] 01 Authentication: Google/email OTP, session expiry, redirects, logout, role separation; public emergency page.
- [ ] 02 Admin: clinic CRUD, uploads, private documents, audit, nonadmin denials.
- [ ] 03 Trust Passport: independent checks, evidence privacy, suspension/revocation, incorrect-data reports.
- [ ] 04 GPS: deny/allow permission, radius, search filters, location privacy, pagination, mobile layout.
- [ ] 05 VetNow: cross-clinic authorization, staff assignments, duplicate booking, capacity race, slot closure, cancellation capacity restoration.
- [ ] 05 VetNow: two concurrent authenticated requests for the final slot; exactly one succeeds.
- [ ] 05 VetNow: Today/Tomorrow IST, custom date, booking card, slow network and mobile/tablet/desktop.
- [ ] 06 Smart Match: admin capability approval/revocation, audit-history display, private evidence, public capability status.
- [ ] 06 Smart Match: species/facility correctness, global ranking across pages, emergency safety, veterinary review, regression.

## 07 — Street Animal Rescue Mode

- [x] Separately administrator-reviewed rescue support with private notes, evidence paths and audit.
- [x] Public rescue claims linked to Trust Passport-eligible published clinics.
- [x] Street Animal Care filters inside the existing search, not a second directory.
- [x] Pet Care and Smart Hospital Matching integration retained.
- [x] Verified rescuer-specific fee display; zero booking fee kept separate from veterinary charges.
- [x] Unnamed rescued animal can request a real VetNow slot without adding a permanent pet profile.
- [x] Administrator review interface, private upload, approval/revocation and audit history.
- [ ] Admin: save claims, upload evidence, approve, revoke, confirm public view changes.
- [ ] Unauthorized user: direct API denials on claims, audit and private evidence.
- [ ] Two distinct users: owner-only rescue appointment retrieval and cancellation.
- [ ] Authenticated booking: unnamed rescued animal, selected species, pending status, clinic confirmation and cancellation.
- [ ] Government/charitable/subsidized/free filters, GPS, species, emergency matching and VetNow availability with genuine listings.
- [ ] Unreviewed clinics: never advertise free, charitable, transport or guaranteed street acceptance.
- [ ] Suspended/unpublished clinic: absent from public view and cannot accept booking.
- [ ] Emergency: reviewed facilities and direct contact; never advise waiting for an online booking.
- [ ] GPS denied: city/PIN works; no exact GPS retention.
- [ ] Mobile/tablet/desktop browser tests, slow-network behavior, keyboard use and screen-reader accessibility.
- [ ] Independent veterinary review before commercial release.

## Read-only and static checks

Run tests/rescue-readonly.sql and tests/vetnow-readonly.sql in PostgreSQL. Run node tests/rescue-static.mjs and node --check assets/app.js in a cloned checkout.

**Status:** Features 07–08 functionality can be deployed but remains not production-certified until real authenticated and clinical tests pass. An empty published directory cannot establish booking or clinical suitability.

## Security advisor findings after Feature 07

Feature 07 private claims use admin-only RLS and its public read model uses invoker-security views with RLS. The current Supabase advisor still flags the following **pre-existing** privileged public views: public_capabilities, smart_directory, vetnow_available and vetnow_directory. Review and redesign these safely before production release; never change invoker flags alone if doing so would break controlled availability or expose sensitive records.

Other outstanding advisor findings: Supabase leaked-password protection disabled, and the authenticated callable SECURITY DEFINER cancellation function requires a dedicated security review to verify intentional access and ownership safeguards.

These findings do not certify or imply a breach; they are explicit mandatory review items, not reasons to remove working booking protections without tests.


## 08 — Transparent Treatment Pricing

- [x] Structured clinic pricing entries: fixed / range / from / free / quote required, species, inclusions, exclusions and rescuer-specific estimates.
- [x] Assigned-clinic staff price submissions; independently administrator-approved public read model.
- [x] Material changes or evidence changes invalidate price approval, with immutable audit trail and timestamps.
- [x] Administrator-only private notes/evidence isolated behind RLS and column-level restrictions; existing private verification bucket reused.
- [x] Public verified pricing comparison, filter by service, species, location and indicated maximum price.
- [x] Interactive cost estimator; unknown and open-ended amounts clearly produce incomplete maxima.
- [x] Doctor pricing cards, VetNow staff controls, admin dashboard link and appointment card indicative consultation.
- [x] Customer discrepancy reports, private submissions and administrator resolution workflow.
- [x] Read-only SQL security smoke checks and arithmetic test cases saved in repository.
- [ ] Actual authenticated staff submission, admin review/revoke, private evidence upload/download and public appearance/disappearance.
- [ ] Real cross-clinic staff authorization, direct API mutation denial, admin note privacy, owner-only customer reporting.
- [ ] Genuine price reporting, admin status changes and review audit in a real clinic session.
- [ ] Compare pricing across more than 500 entries: current frontend loads at most 500 approved price rows; verify behavior at national scale and add query pagination/server filters.
- [ ] Actual browser checks for service, species, rescuer concessions, mobile/tablet/desktop and slow network.
- [ ] Verify consultation prices do not override existing booked fees, no advance/commission/payment gateway.
- [ ] Verify no claimed guaranteed treatment costs, clinical recommendation or medical advice.
- [ ] Independent veterinary review and pricing compliance review before commercial release.

### Feature 08 testing commands

- Run `tests/pricing-readonly.sql` with PostgreSQL.
- Run `node tests/pricing-calculator.mjs` in a cloned checkout.
- Run `node --check assets/pricing.js`; inspect module scripts and all referenced pages.
- Run Supabase security advisors after any schema changes and triage old and new findings.

**Feature 08 remains not production-certified until authenticated, concurrency-related and real-clinic tests are completed. No fabricated treatment price records were published.**


## 09 — Smart Appointment Booking

- [x] Retains genuine VetNow slot locking, capacity checks, and free booking (₹0 booking/advance/platform charge).
- [x] Three-step authenticated appointment request review; pet and unnamed rescued animal paths preserved.
- [x] Expanded status handling: requested, confirmed, rejected, cancelled, completed and no-show. Reschedule request is a separate pending proposal, not a misleading confirmed status.
- [x] Customer upcoming/history, event timeline with timestamps, cancellation of future requested/confirmed bookings, reschedule request and withdrawal.
- [x] Staff protected status actions and explicit acceptance/denial of customer rescheduling through authenticated, clinic-scoped RPC.
- [x] Old slot remains reserved pending replacement approval; new slot row lock and availability/capacity checks prevent overbooking at acceptance.
- [x] Unique partial index prevents duplicate active customer reservations within one slot.
- [x] Cancellation and rejection clear pending reschedule proposals, with audit events.
- [x] Private appointment events with owner/assigned-clinic RLS, status notes, and no public event mutation privileges.
- [x] Branded appointment card with status, IST time, clinic, ₹0 booking; print/save PDF through the browser, downloadable text card, manual optional WhatsApp sharing without visit reason.
- [x] Read-only SQL permission smoke checks executed; pass.
- [x] 12 digital-card, confirmation-label, price and WhatsApp privacy assertions executed from actual repository source; pass.
- [x] Transaction-rolled-back authenticated SQL lifecycle tests: duplicate/full slot, cross-owner and cross-clinic denials, target-full rejection, original slot protection, successful move, confirm, owner cancel, audit history; pass.
- [x] Transaction-rolled-back authenticated SQL privacy/cancel test: pending reschedule cleanup on cancellation/rejection, other customer's events hidden and cancellation denied; pass.
- [ ] Two actual concurrent customer requests against final capacity-1 slot from **separate DB sessions**, verifying exactly one succeeds.
- [ ] Genuine Google/email customer sign-in, assigned-clinic staff sign-in and mobile/tablet/desktop browser UX; currently no genuine published clinics.
- [ ] Live customer/staff request, confirmation, cancellation, rescheduling, history and card printing; manual WhatsApp sharing only after consent.
- [ ] Real clinic contact, fee disclosure, emergency redirection, rescued animal care and pricing integration verified by veterinary reviewer.
- [ ] Test slow network, session expiration, partial failures, and performance of history retrieval for users with >150 appointments or >1,000 events.
- [ ] Accessibility checks including mobile keyboard, screen reader, reduced motion and PDF print output.

- [x] Direct appointment insert hardening: forged staff notes and reschedule metadata rejected; rescued animal species cannot be NULL.
- [x] Rollback-only authenticated SQL intake checks: fake notes, fake reschedule, missing rescue species denied, valid rescued booking accepted.
- [ ] Cross-session capacity concurrency and verified live browser checkout are mandatory even after these rollback-only tests.

**Feature 09's four migrations were applied and committed:**
`20261219143100_smart_appointment_lifecycle.sql`,
`20261219143409_appointment_reschedule_scoped_authorization.sql`,
`20261219143519_appointment_pending_reschedule_cancellation_cleanup.sql`,
`20261219143649_appointment_creation_rescue_species_hardening.sql`.

Read-only test: `tests/appointment-readonly.sql`.
Card assertions: `node tests/appointment-card.mjs`.

### Security advisor findings after Feature 09

The advisor still flags four pre-existing privileged views: `public_capabilities`, `smart_directory`, `vetnow_available` and `vetnow_directory`. Supabase Auth leaked-password protection remains disabled.

The authenticated-callable SECURITY DEFINER function warning now lists **five** functions (previously one): `cancel_own_appointment`, `clinic_appointment_action`, `request_appointment_reschedule`, `review_appointment_reschedule` and `withdraw_appointment_reschedule`. All new functions restrict anonymous execution, set an empty search_path, check authenticated identity, and verify customer ownership or assigned-clinic staff permissions. These are intentional privileged operations needed to protect the old reservation until an atomic slot change, but **a formal security review is still required**; do not interpret a passed test as production certification.

A zero-clinic directory means no real end-to-end service availability or veterinary price correctness can be certified. All fixture-based SQL tests used explicit transactions ending in ROLLBACK, leaving production data unchanged.
