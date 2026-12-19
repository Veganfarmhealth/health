# Feature 10 — Browser regression scope

## Verified before this change
GitHub Actions #50511420345: anonymous professional gate passed at 1440×900, 768×1024 and 390×844. These were real Chromium browser tests using the deployed site, without logged-in sessions.

## Added in this change (requires workflow execution)
`tests/browser-role-mocked.cjs` supplies deterministic responses to Supabase Auth and PostgREST *inside the browser only*, and seeds an explicitly invalid test JWT in local storage. It tests frontend rendering for an administrator with no clinics, customer denial, veterinarian/receptionist pricing restriction, stale permission refresh, Hindi preference save/reload, notification read controls and logout. It does not create accounts, alter the Supabase database, authenticate any account, or establish RLS correctness. Do not count these as real authenticated session tests. If they fail, inspect the workflow logs and fix.

## Remaining certification gates
Real, independently provisioned test users with authorized Supabase login and no genuine customer credentials; browser OAuth/email login and logout; real role revocation, cross-clinic read/write isolation, notifications and preferences persistence, booking capacity/rescheduling; full viewport testing of authenticated screens and final security sign-off. Do not expose production service-role keys in GitHub Actions or public logs. Feature 10 remains open.

## Executed GitHub Actions evidence (19 December 2026)
- Initial simulated browser run #50512230734: the three anonymous Chromium smoke tests passed; simulated admin logout check failed because the test fixture's addInitScript reinserted fake credentials after navigation. This was a **test harness defect**, not an established production logout bug.
- Test harness fix: commit `b0ca8b025f007d565b29b7e67fc969f5d44387f4` seeds fake local-storage credentials only on first navigation.
- Corrected browser run **#50512292023: SUCCESS**. Job logs show three real anonymous access/sizing tests and six deterministic mock-API tests passed: admin empty-clinic screen plus simulated logout; customer denied; veterinarian price restrictions and access-revocation refresh; receptionist price restrictions and access-revocation refresh; Hindi preference save/reload; notification read filtering.
- This is **not** a real authenticated login test, not an end-to-end authorization or RLS test, not an OAuth test, and not a production certification. Mock-only identity uses an invalid JWT, no account credentials, and no Supabase data mutations.
