# Feature 14 — Genuine inference provider release gate (QA only)

**Status:** Disabled; no credentials, subscriptions, paid accounts, hosted inference, or medical-data exports have been activated. The live health page continues to describe the guidance accurately as **rules-based**, not AI diagnosis.

## Implemented architecture

- `supabase/functions/vet-assistant/index.ts`: authenticated Edge Function contract, origin allowlist, request size/turn and consent validation, deterministic emergency-first fallback, atomic per-user quota RPC.
- `adapter.ts`: provider-independent interface; strict language/species validation, text limits and post-generation medication/dosage keyword blocker.
- `cloudflare-adapter.ts`: **dormant** HTTP implementation accepting explicit account ID, secret API token and model identifier only on the server. Max 140 completion tokens, 6.5-second timeout; attempts to redact emails, phone numbers and coordinate pairs. Redaction is not exhaustive for addresses or names; proper consent and privacy review remain required.
- `20261221160000_ai_rate_windows.sql`: per-user atomic quotas of 8 requests per 10-minute bucket and 30 per UTC day, tracked solely as account IDs + time-window counters with a two-day cleanup. The table has no client access or medical text fields; unauthenticated use denied.
- All provider calls are disabled. The dormant adapter has not been wired to the runtime or Supabase deployment.

## Independent external-provider review

**Cloudflare Workers AI:** Official pricing docs describe a daily free allocation of **10,000 Neurons** on the Workers Free plan; using more on the Free plan fails rather than silently upgrading. Cloudflare limits access to some resource-intensive models to paid accounts, and quotas/prices may change. The free allowance is not an authorization to choose a particular model or enable billing. Check exact model eligibility and license/terms and verify no billing/paid plan before any provider call.

- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/changelog/post/2026-05-08-planned-model-deprecations/
- https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/
- https://developers.cloudflare.com/workers-ai/platform/data-usage/

**Privacy:** Cloudflare documents that it does not retain standard stateless Workers AI inference inputs/outputs after they are needed to provide the response, subject to exceptions and operational metadata. Do not interpret this as a guarantee that arbitrary third-party medical information may be sent without consent or legal review.

**Hugging Face Inference Providers:** Published docs describe pay-as-you-go billing and plan-specific included credits. This cannot be assumed to be a free unlimited commercial service.

- https://huggingface.co/docs/inference-providers/pricing

## Exact remaining release dependencies

1. An explicitly approved provider account, verified zero-cost entitlement, chosen currently supported model, model-specific usage/license review, and no payment method or paid tier without owner authorization.
2. A privacy/legal review of third-party transmission of sensitive animal and owner descriptions; plain regex redaction is insufficient. Add explicit consent copy naming the provider and whether prompts leave the app before enabling inference.
3. A qualified veterinary clinician must review the safety boundaries and evaluate adversarial English/Hindi/Hinglish prompts and outputs. The post-generation regex is only a defense in depth.
4. Only then wire the adapter behind explicit server-side enablement and deploy to **disposable QA**; do not deploy to production automatically.
5. Run genuine model integration, refusal, emergency, concurrency, quota and outage tests with synthetic data. Do not claim those tests are complete from stubs.

The database quota migration has been wired into the **disposable integrated CI**. No production migration has been applied.
