# Veganfarm Health — production certification checklist (Features 01–08)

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
