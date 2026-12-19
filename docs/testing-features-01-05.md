# Production certification checklist

- [ ] 01 Google and email login, redirect, logout, session expiry; public emergency page.
- [ ] 02 authenticated admin CRUD, media upload, private documents, audit, nonadmin denial.
- [ ] 03 individual checks, revocation, suspension, public eligibility, reports.
- [ ] 04 GPS permission, radius, filters, search race, mobile layout.
- [ ] 05 assigned staff vs other clinic, customer ownership and cancellation, capacity reduction, overlapping schedules, future completion, closed/past slots, suspended clinic booking.
- [ ] 05 two independent authenticated sessions request final slot simultaneously; exactly one succeeds; cancel winner and verify capacity returns. Use isolated staging fixtures only, never publish fabricated production clinics.
- [ ] 05 custom date, IST midnight, slow network, date selector, mobile/tablet/desktop, digital request card.

Run tests/vetnow-readonly.sql for non-mutating database smoke checks. Authenticated and concurrency tests require isolated fixtures and sessions; not certified by schema inspection.