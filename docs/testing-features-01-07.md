# Veganfarm Health — production certification checklist (Features 01–07)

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

**Status:** Feature 07 functionality can be deployed but remains not production-certified until real authenticated and clinical tests pass. An empty published directory cannot establish booking or clinical suitability.

## Security advisor findings after Feature 07

Feature 07 private claims use admin-only RLS and its public read model uses invoker-security views with RLS. The current Supabase advisor still flags the following **pre-existing** privileged public views: public_capabilities, smart_directory, vetnow_available and vetnow_directory. Review and redesign these safely before production release; never change invoker flags alone if doing so would break controlled availability or expose sensitive records.

Other outstanding advisor findings: Supabase leaked-password protection disabled, and the authenticated callable SECURITY DEFINER cancellation function requires a dedicated security review to verify intentional access and ownership safeguards.

These findings do not certify or imply a breach; they are explicit mandatory review items, not reasons to remove working booking protections without tests.
