# 2026-12-18 development checklist

- [x] Remove duplicate desktop account link; retain desktop account button and mobile menu account link. Commit 6f3a874c6a0588a9f970d4cd8418b7891dbb3271. Re-fetched source: desktop menu account links 0, header account button present, mobile account link present.
- [ ] Responsive browser test and deployment verification: push workflow lookup returned no runs at check time.
- [ ] Doctor/clinic verification and photo upload: live clinics schema inspected; no dedicated verification or photo fields.
- [ ] Availability and admin appointment lifecycle: live appointment_requests has status and requested_at, but no slot reference.
- [ ] Search, filters, comparison, favorites, private medical uploads, notifications, clinic coupons, emergency and ancillary directories, multilingual PWA, accessibility and authenticated security tests: not certified complete.
- [ ] WhatsApp automation and video consultation: only with approved credentials and no unauthorized costs; manual share must be labeled.

Policy: free booking, clinic consultation paid directly to clinic, no advance or platform fee; voice AI deferred. No database writes, billing, or provider records added in this change.
