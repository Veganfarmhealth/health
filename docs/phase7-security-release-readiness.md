# Phase 7 | Release readiness, engineering controls and acceptance checklist

**Scope:** QA branch only. This is not permission to deploy or merge. No production credentials or live patient records.

## Verified-engineering vs final certification
- The combined disposable local Supabase suite tests authorization, appointment lifecycle, private document grants, ownerless rescue IDs, queue issuance and the clinical-record stage.
- Local Chromium / simulated responsive tests cannot establish real-device camera, screen-reader, hosted OAuth/magic-link or real network conditions.
- Ownerless rescue registration does not constitute animal ownership. Clinical records for ownerless animals and delegated rescuer caregivers require a separate authorized relationship. No fictional ownership should be inserted for convenience.
- AI inference remains disabled pending provider authorization, privacy review and veterinarian clinical approval.

## Security release gates (must be independently signed off)
1. Review all SECURITY DEFINER SQL functions, especially those using `auth.uid()`; ensure `SET search_path=''`, explicit schema qualification, restricted EXECUTE grants, appropriate ownership and no bypass via direct DML.
2. Exercise RLS for anonymous, unrelated customer, current owner, former owner, different clinic, receptionist, assigned veterinarian, revoked veterinarian and platform administrator. Verify that staff entitlement cannot be self-assigned.
3. Confirm private Storage select/insert/delete policies and document metadata use the same current owner/animal mapping. **Private bucket and MIME/extension checks do not prove files malware-free.** Implement content-signature validation and quarantine/scanning workflow before accepting real documents.
4. Treat short-lived signed URLs as irrevocable while valid, and downloaded files as outside platform revocation control. Mediate shared-file access and audit each issued request.
5. Review `clinic_queue_entries` for unique clinic-day tokens, no shared customer metadata, atomic concurrent registration, revocation, and Realtime publication/RLS. No fabricated patient wait estimates.
6. Review authentication session persistence, return URL allowlisting, CSRF/redirect flows, Google OAuth configuration and magic-link callback on actual hosted domain; no secrets in JavaScript, logs, source or CI artifacts.
7. Confirm published clinic and network listings have independent verification evidence; never imply real-time emergency hospital, ambulance or rescue availability.
8. Inspect npm/Playwright/Supabase dependency advisories and pin a reproducible lockfile. Run GitHub secret scanning or equivalent approved repository check; rotate leaked values immediately if discovered.
9. Review performance, WCAG with real keyboard and screen reader, physical mobile browser camera scanning and manual rescue/hospital workflows. Preserve the 54 static and 26 authenticated axe suites.

## Recovery, backup and rollback preparation
1. Back up Supabase production Postgres, Auth/role metadata and the private Storage bucket with a documented, tested restore procedure **before** any approved production deploy.
2. Verify a disposable restore of the backup, including Storage metadata/object consistency and audit logs, before the release gate closes.
3. Inventory every QA-only migration and replay in strict timestamp order against an independently disposable database; DO NOT use `supabase db push` to production from this branch.
4. Favor forward-fix migrations instead of destructive rollback of audited clinical data. For a failed release, disable newly gated features, revert static deployment and apply a separately approved database repair without deleting medical audit history.
5. Validate consent revocation and current ownership again after database recovery. Define retention, deletion and legal hold rules with organizational/privacy approval.

## Physical and hosted acceptance checklist
- Two actual mobile devices with browsers, QR scan/camera permissions, offline and slow-network conditions.
- Actual keyboard-only journey: sign-in, booking, owner consent, veterinarian consultation, reception queue, rescue care and SOS.
- Screen reader: VoiceOver on iOS/macOS and TalkBack or NVDA with meaningful labels, focus order, modal focus trapping, live status announcements.
- Hosted authorized customer and clinic staff Google OAuth and email magic-link using real redirect origins (no test login credentials in reports).
- Licensed/approved asset inventory; confirmation of animal photographs and branding rights.
- Clinical review of symptom escalation and veterinary documentation. No automatic diagnosis/prescription.
- Verified emergency clinic, transport and ambulance sources, emergency contact numbers and Indian regional coverage. Call each service before claiming availability.

## Release decision
**Current state: NOT RELEASE CERTIFIED.** CI success is necessary but not sufficient. Keep PR #9 draft and production `main` unchanged. Do not approve a paid service, real AI model or migration without explicit authorization.
