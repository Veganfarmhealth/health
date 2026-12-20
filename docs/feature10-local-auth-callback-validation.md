# Feature 10 — local automatic Auth callback verification

## Result (20 December 2026)

GitHub Actions [#50597262085](https://github.com/Veganfarmhealth/health/actions/runs/50597262085) completed successfully on the isolated `feature10-auth-callback-qa` branch. Draft PR #2 remains unmerged.

### Root cause and correction

The local Playwright browser test followed a real magic-link verification HTTP redirect into `auth-callback.html`. That redirected document bypassed the QA HTML-rewrite hook, retaining the hosted production Supabase API address. `setSession` then attempted `/auth/v1/user` against the hosted address and returned `AuthRetryableFetchError`. This was a local QA harness-routing defect, not an established production authentication defect.

The QA harness now resolves the genuine one-time verification request without following the HTTP redirect, validates the locally issued callback destination, and opens that callback URL through a separate Chromium browser navigation. The app HTML is thereby rewritten to the local Supabase endpoint. The SDK executes the genuine callback and verifies the actual Supabase user.

The callback URL, access tokens, refresh tokens and QA service-role key are **never written to logs or committed**. Navigation exceptions are sanitized.

### Successful actual test evidence

The job logs reported:
- `AUTHORIZATION TEST TOTAL 36 PASSED` across isolated identities and two synthetic clinics.
- `LOCAL QA CALLBACK HTML {"rewrittenToLocal":true,"hasProductionEndpoint":false}`.
- Automatic magic-link callback and clinic-owner portal access **PASS**.
- Authenticated 1440×900, 768×1024 and 390×844 viewports **PASS**.
- Browser session persistence across reload **PASS**.
- Secure logout and professional workspace removal **PASS**.
- Veterinarian pricing administration denied **PASS**.
- Existing veterinarian session loses access following role revocation **PASS**.
- Authenticated ordinary customer denied professional access **PASS**.

The test used genuine Supabase Auth sessions and application RLS against throwaway **local** services. Cleanup stopped those services. No genuine production clinic or patient records were accessed or modified.

### Remaining sign-off conditions

- Independently confirm production Google OAuth with authorized interactive credentials; local email-link QA is not a hosted OAuth success.
- Complete any remaining authenticated receptionist/admin portal acceptance and full notification/settings browser workflows not exercised by this run.
- Review and approve draft PR #2 before merging. Main/production was intentionally unchanged.
- Feature 10 remains open; project remains 9/19 (47.4%). Do not assume Feature 11 is released.
