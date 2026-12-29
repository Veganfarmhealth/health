# A-10 clinical completion → Developer B financial and notification contract

**Development-only contract; no production deployment or payment collection is performed by this branch.**

## Authoritative source and event identity

- `public.vfh_treatment_completions`: one append-only row per completed, checked-in, owned-animal appointment. Unique `appointment_id`; database-generated `id`, `doctor_id`, `animal_id`, `clinic_id`, `completed_at`.
- `public.vfh_treatment_event_outbox`: one immutable `treatment.completed.v1` event key per completion, with the completion UUID as the unique primary key. An outbox insert signifies **persisted pending work**, not a delivered push/email, a paid bill, or a transfer.
- `public.vfh_animal_treatment_status`: current owner-private status card, reflecting the latest authored outcome. `treatment_completed` and `fully_recovered` are distinct.
- `public.vfh_national_treatment_summary`, `public.vfh_national_treatment_breakdown`, `public.vfh_admin_treatment_feed`: account-session and administrator-gated reporting, with no patient diagnosis in the general admin feed.
- `public.vfh_clinical_qr_tokens`: private opaque one-use ten-minute clinical access tokens; QR contents never travel in financial events.

## Event payload fields permitted to B

`treatment_id`, `appointment_id`, `doctor_id`, `clinic_id`, `animal_id`, `completed_at`, `outcome`, `total_charge_paise`, `itemized_bill` only as needed for authorized reconciliation. `diagnosis`, `treatment_performed`, prescriptions and private clinical history **must not** leave the clinical privacy boundary for billing/aggregate notifications.

Financial processing must read via a separately authorized server-side integration, not a client impersonating an administrator, with strict replay/idempotency and an audit trail. B should add a narrow server-only finance projection/consumer with least privilege rather than making `vfh_treatment_completions` publicly readable.

## Business rules owned by Developer B

1. An independently verified doctor gets one lifetime 90-consecutive-day trial, beginning at **first successfully authorized Doctor Dashboard opening** after verification, never merely at signup.
2. Trial belongs to the permanent reviewed veterinary professional identity, not the email, mobile, account, browser, device or clinic. Duplicate and ambiguous credential matches receive human review before linking; avoid erroneously charging two distinct people.
3. Trial: 0% platform commission, unlimited eligible completed treatments. After 90 days: 20% on eligible *paid* treatments as disclosed and agreed. No double-charges on event retries.
4. Doctors set their own treatment prices. `total_charge_paise` is the doctor-declared clinical bill, **not** confirmed customer payment or net settled revenue.
5. After confirmed settlement, reserve 50% of actual VEGANFARM HEALTH commission revenue for VEGANFARM Movement animal treatment, separately tracking promised, allocated, transferred and refunded funds.
6. Build tax, GST, refund, chargeback, cancellation, amendment, service-fee inclusion/exclusion and dispute policies before any real charging. Do not auto-collect based on the presence of a completion row alone.

## Known limits and required follow-up

- A-10 initial QR and completion route deliberately rejects ownerless rescue appointments and historical bookings without an authoritative owned animal UUID. A separate verified rescuer/custody and consent mechanism is required; never fabricate ownership.
- The private owner-animal treatment status is **not** an automatic update to the separate VEGANFARM Movement Welfare production website. Only implement approved public-safe sync after a separately authorized cross-site contract.
- Financial event consumption and external notification delivery are **not yet implemented**; outbox `delivered_at` must remain null until a real verified consumer has safely delivered the event.
- A treatment can be completed while recovery is still in progress; a follow-up should not close rescue care prematurely.
- Physical camera scanning, actual payment settlement, clinical professional credential verification outside disposable synthetic QA, hosted schema equivalence and production deployment remain separate certification steps.
