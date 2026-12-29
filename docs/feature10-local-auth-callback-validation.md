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

## Expanded real-session browser acceptance — 20 December 2026

GitHub Actions [#50597777097](https://github.com/Veganfarmhealth/health/actions/runs/50597777097), commit `0ea85c94e0f6674d4eb6c953df5a256d3efc2eb3`, **completed successfully** on the isolated branch with **36/36 local database authorization checks and 18/18 actual Chromium browser checks**. Tests use **genuine local Supabase Auth tokens**, local RLS, synthetic clinics and browser sessions, not mocked frontend API responses.

The previously passing clinic-owner automatic email callback, 1440×900 / 768×1024 / 390×844 viewport checks, reload session persistence, secure sign-out, veterinarian pricing restriction and revocation, and customer denial all passed again.

New real-session checks additionally passed:
- Platform administrator can open professional dashboard and access platform-scoped pricing.
- Administrator changes Hindi preference, saves it, reloads and retrieves the persisted value.
- Administrator loads actual local clinic notification events.
- Receptionist gets assigned-clinic dashboard while pricing administration is hidden.
- Receptionist cannot open an unrelated clinic's settings with a forged clinic query parameter.
- Receptionist saves Hindi language and disables schedule notifications; both preferences survive reload.
- Disabled schedule category is filtered from the receptionist notification center.
- Notification read status survives browser reload.
- Removing the receptionist's staff assignment causes their existing browser session to lose notification access.

The fixture runs against an isolated GitHub Actions local Supabase instance; no real clinic, patient, service-role credential, paid service or production record was affected. Database cleanup occurs when the isolated services are stopped.

### PR #2 production review

The changed files were inspected: `auth-callback.html`, `pro.html`, local GitHub Actions workflow, local Supabase config, two browser/Auth test scripts, and this QA document. The callback replaces URL history before using tokens; requests a verified `getUser()` after the SDK session exchange; does not store secret credentials in source or tests. In local QA the browser callback is loaded with local Supabase configuration, after a real one-time verification redirects into an authorized callback URL. The QA-only Mailpit port changes are local testing configuration.

**Open production release gates**: hosted Google OAuth with authorized user interaction and verification of configured redirect URLs, production callback behavior with the actual hosted Supabase project, review of auth-provider deployment settings, and explicit release approval. Successful isolated QA alone is not certification for hosted OAuth. The PR intentionally remains draft and unmerged; Feature 10 remains open, overall 9/19.

## Hosted Google OAuth initiation preflight (20 December 2026)

Credential-free hosted entrypoint check added in commit `005d02971fd65e889c06bc4ffba5f26b999eca98` to `tests/local-qa/hosted-google-entrypoint.cjs` and `.github/workflows/local-auth-qa.yml`.

GitHub Actions run [#50598271587](https://github.com/Veganfarmhealth/health/actions/runs/50598271587), job `hosted-oauth-entrypoint`, **PASSED**. Logs: `PASS hosted Google provider authorization start: HTTP 302, destination host accounts.google.com`. The actual hosted Supabase project was contacted using a public authorization-start GET, with the proposed production callback URL; no user credentials, access tokens, service-role key, accounts, patient records, or paid providers were used. Only the HTTP status and destination hostname were logged.

**This confirms only provider initiation**, not that Google consent/login succeeded, the proposed callback is allowlisted, the hosted callback page is deployed, PKCE/token exchange succeeded, or a browser session exists. These remain independent release gates. The QA branch and draft PR must remain unmerged until hosted callback acceptance is possible.

### Stronger hosted provider metadata check

The enhanced Google preflight in commit `433bdb07bdc3b2bd37e61bc80cee16a660eccade` passed in [#50598382467](https://github.com/Veganfarmhealth/health/actions/runs/50598382467), `hosted-oauth-entrypoint` job. The actual hosted OAuth authorization redirect returned HTTP 302; its Google authorization request used `https://fkktmbffvwyhgcbppwtv.supabase.co/auth/v1/callback` as the redirect URI, specified OAuth `response_type=code`, contained state and a nonempty client ID, and included the email scope. No client identifiers, state, tokens, full redirect URLs, secrets or user credentials were logged.

This validates **provider-side initialization and callback destination**, NOT end-to-end OAuth consent, Supabase app redirect allowlisting, email callback delivery, or signed-in browser session. Hosted interactive authentication remains pending.

## Full QA regression confirmation and hosted security warnings (20 December 2026)

**Complete workflow result**: GitHub Actions [#50598382467](https://github.com/Veganfarmhealth/health/actions/runs/50598382467) finished **SUCCESS** (both `hosted-oauth-entrypoint` and `local-auth` jobs passed), at commit `433bdb07bdc3b2bd37e61bc80cee16a660eccade`. The local job again passed all **36 database authorization** and **18 authenticated browser** assertions. The hosted job passed provider initiation, Google redirect URI, OAuth code response, state and email scope. This does not establish completed hosted email/Google sign-in.

**Current Supabase hosted security advisor** (project `fkktmbffvwyhgcbppwtv`) returned two warning categories:
1. [Leaked Password Protection Disabled](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) — warning. The professional portal uses Google/email magic links and does not ask users to set passwords; disabling password protection is still a platform Auth warning, not proof of an exploitable website defect. Review the password-provider policy and plan/feature availability before enabling. Do not activate paid tiers without authorization.
2. [Signed-In Users Can Execute SECURITY DEFINER Function](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) — warning, **five** explicitly exposed privileged appointment RPCs: `cancel_own_appointment`, `clinic_appointment_action`, `request_appointment_reschedule`, `review_appointment_reschedule`, `withdraw_appointment_reschedule`. These are intentional authenticated API entry points subject to database-level clinic/owner checks. The 36 real local authorization tests validated cross-clinic and ownership denials and revocation, but their `SECURITY DEFINER` exposure remains a security-review item, not an automatically cleared warning. Do not indiscriminately revoke these RPCs, which would break legitimate bookings.

**Hosted email acceptance limitation**: the production professional login requests a one-time link with `shouldCreateUser:false`. A genuine hosted end-to-end callback requires an existing, authorized test user and access to its inbox; this cannot be safely inferred from a public OAuth or endpoint preflight. Creating a hosted test identity, generating a one-time credential or using another person's inbox without authorization is out of scope. The final hosted email callback and Google consent/browser journeys therefore remain unpassed. Verify the exact `https://veganfarmhealth.github.io/health/auth-callback.html` redirect in Supabase Auth URL configuration before production release.

**Release state**: PR #2 is draft and unmerged. The main branch and deployed professional page are unchanged by this QA work; the callback file exists only in the QA branch. Keep Feature 10 open and tracker at 9/19.
