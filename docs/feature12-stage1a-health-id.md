# Feature 12 — Universal Animal Health ID: Stage 1A

**Status:** Isolated development branch. Not deployed, released, or full-feature certified.

## Implemented
- `animal-health-id.html`: signed-in animal owner's private list of stable IDs with an explicit issuance action.
- `account.html`: link to Animal Health IDs.
- `supabase/migrations/20261220144500_animal_health_id_stage1a.sql`: owner-only issuance RPC, stable randomized ID, restricted table access with RLS.
- `tests/local-qa/animal-health-id.cjs`: genuine local Supabase owner and non-owner sessions testing API permission boundaries.
- `.github/workflows/feature12-animal-id-qa.yml`: disposable local schema and Auth regression. No hosted keys or patient records.

## Privacy and safety
- IDs contain only a random token, not names, dates, exact GPS locations, patient details, or personal identifiers.
- The raw health ID table is not anonymous-public. RLS allows only an animal's present owner to read their animal ID.
- Issuance is via a narrowly permissioned RPC. Customers cannot directly insert, update or delete IDs.
- This stage does NOT share medical records with clinics, transfer animal ownership, or establish authenticated consent-based professional access.
- No AI diagnosis or prescriptions.

## Still required
- Verify the latest GitHub Actions run and address any failures before Stage 1A acceptance.
- Add explicit animal identity verification/claiming rules and consent-based clinic record access.
- Handle rescuer/stray cases without inventing permanent owners.
- Add clinical history integration only after Feature 13 medical record permissions are available.
- Full browser E2E, accessibility, responsive QA, hosted test and final release approval.

**Do not merge automatically.** Overall tracker remains 9/19 completed.

## Independently verified local security run

- GitHub Actions [#50599909797](https://github.com/Veganfarmhealth/health/actions/runs/50599909797): completed successfully.
- 11/11 genuine local Supabase Auth and RLS assertions passed.
- Verified no anonymous or nonowner issuance/read access, stable ID issuance, no direct client writes, and separate identifiers for separate animals.
- Throwaway test services shut down; hosted and production records were not used.
- The owner's actual browser journey and hosted integration still need acceptance before release.