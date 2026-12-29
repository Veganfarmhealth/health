# B-10 — Emergency Services, Business Automation & Financial Infrastructure

**Development baseline:** `a3f44cb80a4f24664f0670aaaeef13b65008bd70`  
**Deadline:** 2026-12-31 (engineering target, not a release certification)  
**Early Access target:** 2027-01-01  
**Production:** `main` remains protected. All real payment collection, commission charging and disbursement must remain disabled until approval.

## Existing platform contracts (do not rebuild or weaken)
- Reviewed professional invitation requires all four independently verified stages and a currently verified clinic: `20261228081000_professional_activation_stage_gate.sql`.
- Clinical completion and append-only notification contract: `20261227031000_a10_treatment_completion_reporting.sql`.
- Private Support case and attachment lifecycle already exists: `20261227031000_support_centre.sql` and `20261228071000_support_private_attachments.sql`.
- Existing rescue directory, healthcare referrals, doctor schedule and account-enforcement RLS must continue to work.

## Workstream 1 — emergency orchestration
1. Add ownerless-animal emergency case identity, custody/consent attestation and authenticated rescuer assignment with a strictly enforced case state machine.
2. Add verified ambulance and doctor availability time windows; mark unconfirmed providers distinctly.
3. Add referral requests, destination acceptance/rejection, reassignment, escalation, expiry and audited professional access revocation. Do not pretend an ambulance is dispatched merely because a request exists.
4. Preserve Support privacy with private attachments and case history; never publish animal/caregiver contacts or medical files.
5. Implement mobile first-responder UI and clinical handoff. Reuse existing verified referral and doctor schedule data where possible.

**Emergency acceptance:** failed authorization, stale availability, canceled referrals, concurrent responder acceptance, rescuer consent, role revocation and cross-case data isolation have dedicated SQL and authenticated browser tests.

## Workstream 2 — finance and doctor business infrastructure
1. Add immutable `professional_identity` or equivalent registrar-linked verified-professional fingerprint; cross-account duplicates require manual review, not a fresh trial. Preserve privacy of identity evidence.
2. Begin the *only* lifetime 90-day free trial on first **authorized server-side Doctor Dashboard access** (not signup or first page paint); use database time, concurrency-safe unique ownership and idempotent activation. Audit every attempt.
3. Create versioned, effective-dated commission policy (initial proposed 20%) with explicit legal-clearance and enabled flags **false** by default. Never apply a new rate retroactively.
4. Model doctor-funded coupons with authorization, budget/caps, immutable redemption and refund handling. Do not silently charge customers extra.
5. Model invoice -> verified payment -> applicable commission -> doctor payable -> settlement -> reconciled bank transfer separately. Distinguish cash, gateway, sponsored and charity treatment payments; never infer collection from treatment completion alone.
6. Produce an append-only accounting ledger and auditable Finance Command Centre with payment status, commission, refunds, adjustments, outstanding doctor balance and settlement runs. Weekly cash commission settlement requires an explicitly approved, documented collection mechanism rather than fictitious bank movement.
7. Allocate 50% of **actually collected and reconciled commission revenue** to a separate animal-welfare liability/fund accounting record. Track allocation, authorization, actual transfer and reversal distinctly; never imply allocation is a completed transfer.
8. Implement gateway-neutral bank/payment adapters. Verify signed events with provider-specific key/cert configuration, timestamp tolerance, replay protection, amount/currency/invoice matching, payment ownership, immutable raw event hash and UNIQUE provider transaction/event IDs. Untrusted callbacks must never mark payment verified.
9. Generate physician-visible settlement and earning views scoped to the current authorized professional; queue deduplicated notification events for verified payment and confirmed settlement. Retry outbox delivery separately; don't mark notified without provider acknowledgement.
10. Add functioning responsive financial dashboards with empty/error/loading states; no fabricated revenue or payment statuses.

**Finance acceptance:** double-event delivery, webhook forgery, wrong invoice/amount/currency, concurrent settlement, duplicate identity, trial reentry, RLS bypass, reversed payment, payout callback forgery, declined payment, revoked doctor and cross-clinic isolation are denied in real database tests.

## Integration plan
- Preserve original A-10/B-09 branches; base this work exclusively on the exact integrated commit.
- Keep migrations append-only and timestamp ordered; avoid replacing existing functions without an audited backward-compatible upgrade.
- Do not introduce client-side admin permissions, privileged API keys or service-role keys.
- Tests must include disposable historical migration replay, local Supabase GoTrue real-session auth, RLS role matrix, payment and emergency race cases, Chromium/WebKit mobile journeys and full platform regression.
- All workflows must report the *same final exact candidate SHA* and provide run URLs, meaningful test counts and fixes. Re-run after changes.
- Hold production until legal/provider approval, physical QR-camera validation, signed-document access checks, genuine session revocation and full authenticated customer/doctor journeys are certified.

## Mandatory final evidence
File-by-file implementation diff, database contracts, migration replay output, exact final SHA, five-or-more relevant Actions run URLs, actual authenticated browser screenshots, outstanding blocks, and explicit statement that production `main` was untouched.
