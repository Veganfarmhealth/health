# Veganfarm Health branded authentication emails (QA only)

Six mobile-responsive, table-layout Supabase Go HTML templates are in `supabase/templates`. The templates use the existing repository brand mark and a readable wordmark, plus a fallback when images do not load. An unlicensed external veterinary photograph is deliberately **not** embedded in transactional emails.

- Magic-link sign-in
- Email confirmation
- Invitations
- Password recovery
- Email change
- Reauthentication (OTP, no link)

The supported local Supabase CLI settings are in `supabase/config.toml`, and `node tests/local-qa/auth-email-branding.cjs` validates all six. Existing local email delivery tests run via Mailpit. **These files are not automatically applied to hosted QA or production.**

## Hosted provider limitation

Supabase hosted Auth templates require configuration in the hosted project's Auth Email Templates screen or an approved supported management action. According to Supabase documentation updated in 2026, Free projects created on or after June 3, 2026 cannot customize hosted templates using the built-in email sender without custom SMTP, Send Email Hook, or a paid entitlement. Do not buy any service or modify production auth without explicit approval.

Use the exact `{{ .ConfirmationURL }}` token only in the five link-based templates. Reauthentication uses `{{ .Token }}`. Do not substitute a static URL, hardcode a magic-link token, enable link tracking, or send authentication links through untrusted redirects. No real login link or secret belongs in this public repo.

The project uses the GitHub Pages website and existing Supabase Auth callback logic. QA authentication redirect and real hosted email behavior must be tested independently and cannot be declared production-certified from this local template implementation.
