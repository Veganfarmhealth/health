# Veganfarm Health — Evidence-based feature completion tracker

Updated in Phase 13 from the integrated QA branch. This tracker **does not** certify production deployment or externally validated clinical operations.

## Completion rules

- **Engineering complete**: all original functional acceptance criteria implemented (not merely a passing partial test).
- **Integrated QA passed**: exact final commit's full integrated workflow successful, including genuine isolated Supabase roles and browser regressions.
- **Hosted acceptance**: real QA-hosted Auth/Storage/Realtime and real independently vetted provider/onboarding sessions, where applicable.
- **Production certified**: release approval after security, accessibility, operational and rollback checks on the actual release candidate. **None certified.**
- Count only original roadmap milestones, not isolated additions.

**Recorded baseline 9/19 (Features 01–09). Production certified 0/19.** The engineering milestone count is unchanged pending review of remaining original criteria and completion of current Phase 13 regression tests.

| Feature | Original capability | Engineering / integrated QA | Hosted / external acceptance | Production |
|---|---|---|---|---|
| 01 | Login and customer authentication | Previously recorded implemented; isolated Auth tests | Hosted sign-in review pending | No |
| 02 | Admin dashboard | Previously recorded implemented; isolated authorization tests | Production administrator operational review pending | No |
| 03 | Trust Passport | Previously recorded implemented; verification controls | Genuine practitioner validation pending | No |
| 04 | Advanced nearby discovery | Previously recorded implemented; isolated search tests | Real listing coverage pending | No |
| 05 | VetNow schedules | Previously recorded implemented; slot/conflict testing | Hosted calendar/clinic use pending | No |
| 06 | Hospital matching | Previously recorded implemented; capability checks | Provider capability validation pending | No |
| 07 | Rescue mode | Previously recorded baseline; revalidate full scope | Real rescuer acceptance pending | No |
| 08 | Transparent pricing | Previously recorded implemented; tests | Genuine clinic fee acceptance pending | No |
| 09 | Appointments | Previously recorded implemented; lifecycle QA | Real clinic booking acceptance pending | No |
| 10 | Professional portal | Substantial implementations; original criteria review still open | Hosted auth/team acceptance | No |
| 11 | Digital reception and QR | Substantial check-in, walk-in and browser QA | Physical QR camera/scanner workflow | No |
| 12 | Animal health ID | Owner/ownerless identity and access QA implemented; original criteria review open | Real rescuer/caregiver testing | No |
| 13 | Medical records and recovery | Private Storage, owner and caregiver grants (43 auth/16 browser in Phase 12), clinical timeline; end-to-end clinical workflows incomplete | Hosted Storage and independent clinical/security review | No |
| 14 | Multilingual AI assistant | Voice/text UI and mock-adapter tests; real inference disabled pending approval | Licensed provider, clinical safety and privacy approval | No |
| 15 | Emergency SOS | Public SOS browser QA, integrated provider discovery incomplete | Real independently verified emergency services | No |
| 16 | Live queue | Existing 34 authorization checks; Phase 13 customer and staff Realtime/session cleanup code commits d35b360, 2967aa2; dedicated reliability test coverage pending | Hosted Realtime, network and clinic sessions | No |
| 17 | Healthcare Network | Approved directory, verified links, referral lifecycle, destination inbox; Phase 13 material-edit/re-verification/privacy migration, UI and tests under integrated QA | Real provider identity and clinic-affiliation evidence, hosted referrals | No |
| 18 | Security and release | Audit/checklist and Phase 13 stricter provider and link verification-column grants under integrated QA | Independent security review, backup/restore rehearsal, release signoff | No |
| 19 | Premium experience | Responsive, visual, accessibility and performance suites exist; new pages/physical device pass still needed | Physical devices, screen readers, photography rights | No |

## Phase 13 active changes (isolated QA only)

- `d35b360b6f89d2f79ec3a01eb7a7d667a1251055`: customer queue session and Realtime stale-data protections.
- `2967aa293192012ec94bf19347568cd087c6fcea`: clinic-specific staff queue channel and request isolation.
- `1c861e282fb4e48fb51f99a515e1fdf389f43da0`: administrator-only provider editing; mandatory re-review on material changes; revoke linked affiliations and active referrals; restrict direct PostgREST review-column grants; private audit.
- `21a276ce72acaccb592c4a8babf8ef0b940f2dbd`: administrator editing, verified-review history and protected evidence queries.
- `a40c6f4283e0b0f22699a4c415b2299e2a16dab7`: genuine Auth/PostgREST security regression scenarios.
- `7a0aee382089735f44836b1c2d93f7ae3087f0ea`: genuine authenticated admin Chromium, mobile and axe test.
- The integrated QA workflow now replays the new migration and both test suites. **Do not mark them passing until the matching final SHA workflow succeeds.**

## Specific open risks

1. Confirm schema-level and column-level PostgREST grants deny `verification_note`, `reviewed_by`, link `evidence_note` and `verified_by` to anonymous/customer/professional clients.
2. Confirm an edited provider cannot revive previously accepted referrals on fresh approval/affiliation.
3. Complete dedicated subscriber cleanup, session expiry, stale-response and multi-clinic adversarial browser tests.
4. Confirm hosted Auth, Storage and Realtime behavior with synthetic QA records; never use real patient data for destructive tests.
5. Complete original requirements, independently verify providers, run independent security, accessibility and rollback exercises before release.

Production `main` and production Supabase remain outside this QA change scope. PR #9 must stay draft and unmerged.
