# VEGANFARM HEALTH B-07 — Development Handoff (Not Production Certification)

Ownership: Developer B. Integration Engineer owns integration branch and shared queue files. Developer A owns `account.html`, clinical and booking UI.

## Implemented development routes

- `support.html`: signed-in customer support tickets, private ticket history and replies. Existing alternative email: veganfarmmovement@gmail.com.
- `admin-support.html`: authorized administrator ticket search, assignments, replies and private notes/audit.
- `privacy-requests.html`: signed-in privacy access, correction and deletion *requests*. Owners may cancel eligible pending/reviewing requests.
- `admin-privacy-requests.html`: independent administrative review of privacy requests, without account deletion.
- `assets/vfh-locale.js`: manual Hindi, Marathi, Gujarati and English strings for supported B-07 page labels, browser persistence through the existing `vf-language` localStorage key, immediate switching, fallback. It does not translate medical/user data. Further verification and whole-site integration are still required.

Developer A can add links to `support.html` and `privacy-requests.html` from `account.html` once integration review approves. Do not separately edit `account.html` in Developer B.

## Isolated migrations

- `20261227031000_support_centre.sql`: owner-scoped support tables, thread messages, admin-only private notes/audit, server-side search, documented workflow, serialized request keys and rate limits.
- `20261227034000_privacy_requests.sql`: private request submission, status, cancellation, independent review and audit. No deletion, personal-data export or record retention cleanup is performed by this migration.

Migrations have not been applied to a hosted database. Exact-commit local replay must pass before integration.

## Acceptance tests

- `tests/local-qa/support-centre.cjs` validates genuine local Auth tokens, RLS isolation, idempotency, admin notes/assignments and bans.
- `tests/local-qa/privacy-requests.cjs` validates genuine local Auth tokens, cross-owner isolation, states, cancellation and fake-deletion prevention.
- `tests/local-qa/b07-service-browser.cjs` validates authenticated customer/admin browser workflows and responsive behavior; do not claim browser acceptance until this passes.
- `tests/local-qa/b07-locale-browser.cjs` tests four locales and responsive layouts independently of Auth.
- `.github/workflows/b05-account-discovery-qa.yml` includes isolated B-05 and B-07 API + browser coverage on the developer branch; it does not alter integration ownership.
- `.github/workflows/b07-localization-qa.yml` runs independent public localization tests.

## Known limitations / integration blockers

1. Support attachments are not enabled yet; do not store customer files in public Storage or promise upload support.
2. Privacy submission is *not* account deletion. Secure export, sensitive-action reauthentication, retention execution, legal holds and actual completion proof need separate design/QA.
3. Customer support notifications have not been configured; do not claim email/SMS notifications.
4. Language translations presently cover explicitly tagged strings on newly added B-07 service/admin pages, not the entire website. Authenticated cross-device preference synchronization is still needed.
5. Previously issued Storage signed links and refresh-token termination are not certified by these workflows.
6. Emergency SOS, existing queue source, Feature 10–13 clinical files and Developer A's account flows were not rewritten.
7. Development-branch Auth/browser QA does not establish hosted migration equivalence or production deployment readiness.

Never merge or deploy this branch without exact-commit local QA, integration regression, independent review and a verified rollback plan.
