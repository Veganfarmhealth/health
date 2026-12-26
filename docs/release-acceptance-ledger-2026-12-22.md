# Veganfarm Health — Feature 10–19 evidence and release acceptance ledger

**Audit date:** 22 December 2026. **Branch:** `veganfarm-integration-qa`. **Tested source commit:** [`632d5e0ec54bd0218c9f3e601dac7530e70017f2`](https://github.com/Veganfarmhealth/health/commit/632d5e0ec54bd0218c9f3e601dac7530e70017f2).

**Exact-head automated evidence:** [integrated QA #50970744726](https://github.com/Veganfarmhealth/health/actions/runs/50970744726) **SUCCESS**, both combined application and visual jobs; [local Auth QA #50970744736](https://github.com/Veganfarmhealth/health/actions/runs/50970744736) **SUCCESS**. These runs used disposable local Supabase, synthetic identities and records; they did not test hosted QA or establish production readiness.

**Scope:** Inspect existing implementation and original requirements in `docs/feature-roadmap.md`, `docs/feature-completion-tracker.md`, `docs/phase7-security-release-readiness.md`, `docs/feature14-provider-release-gate.md`, and the tests in the successful integrated workflow. The older roadmap's implementation labels for Features 11–19 are stale relative to the QA code. The original acceptance criteria still govern closure. This ledger is an evidence-to-gate matrix, **not a feature completion certification**.

## Evidence-to-acceptance matrix

| Feature | What passed on tested SHA | Open original criteria and independent gate | Count as engineering complete? |
|---|---|---|---|
| 10 — Professional portal | Local real-session browser portal and authorization journeys; 36 local authorization assertions across roles; authenticated responsiveness and cross-feature journeys | Hosted Google OAuth/email return paths with real consenting testers; actual owner/vet/receptionist onboarding; all original role, notification, settings and state-transition acceptance; final independent security approval | **No — formal acceptance remains open** |
| 11 — QR digital reception | Check-in **21**, walk-in **19**, QR database **19**, authenticated QR browser **10**, customer-to-reception **22** assertions passed | Actual clinic/doctor QR identity verification, physical iOS/Android camera scan and denial/retry, operational receptionist walkthrough, hosted role revocation and end-to-end workflow review | **No — real devices/operations outstanding** |
| 12 — Universal Animal Health ID | Owner animal ID **11**, ownerless rescue ID **31**, authenticated ID browser **5**, private owner and role checks | Original photograph/species/breed/age/identification card and privacy-preserving QR acceptance; rescue ownership claims and transfer review; end-to-end medical consent/clinic record integration, real rescuer workflow and hosted QA | **No — incomplete original acceptance** |
| 13 — Medical records and recovery | Private Storage **17**, clinic sharing **27**, caregiver authorization **43**, caregiver Chromium **23**, clinical timeline/recovery **29**; the three delayed-successful-Storage races (revocation, expiry, signout) passed with real local services | Hosted private bucket/RLS, file content-signature scanning and quarantine, prescriptions/vaccinations/reminders, clinical data ownership and retention/deletion policy, clinic/professional sharing, signed-link and post-download risk review, independent healthcare/privacy sign-off | **No — external and functional gates open** |
| 14 — AI health/voice | Guided intake **28**, voice browser controls **9**, local real Auth **35**, adapter contracts/behavior **10/16/11** | Genuine provider **disabled** pending explicit approval (including zero-cost model/license), explicit provider/data-transfer consent, independent veterinarian-reviewed Hindi/English/Hinglish adversarial safety, real input/output/microphone/speech device tests, safe fallback | **No — no claim of live inference** |
| 15 — Emergency SOS | Genuine anonymous SOS browser **38** at 390px/1440px, including accessible location hover, approved categories/species/PIN, denial and offline transport fallback | Individually verify actual ambulance/transport/emergency hospitals and phone numbers; regional coverage and accessibility on physical phones; never claim live dispatch or arrival time | **No — provider verification needed** |
| 16 — Live digital queue | Atomic queue DB **34**, authenticated multi-client clinic/session/permission browser **24** | Hosted WebSocket Realtime subscribe/reconnect and role revocation, actual simultaneous clinic devices and receipt/session transitions, patient privacy review; original estimated-wait requirement needs a reliable sourced solution or explicit scoped acceptance decision—**never fabricate ETA** | **No — hosted and ETA gate open** |
| 17 — Healthcare Network | Network auth **22**, provider edit privacy **59**, protected administrator Chromium **16**, referral auth **33**, referral browser **10**, destination inbox auth **31**, inbox browser **10** | Real verified hospitals/specialists/labs/transport and affiliation documents, genuine recipient clinic referrals, onboarding audit, verified India coverage, hosted RLS and privacy signoff | **No — provider/network validation open** |
| 18 — Security and launch | Local RLS, authenticated app journeys, accessibility and test automation are green | Independent SECURITY DEFINER/RLS/storage review; dependency advisory and secret checks; file malware quarantine; backup/restore rehearsal and recovery; approved hosted OAuth/security checklist and release sign-off | **No — release blocked** |
| 19 — Premium UX | Sitewide **405**, accessibility smoke **162**, axe static **54 scans**, local performance **68**, premium visual **18**, genuine auth responsiveness **30** | Full physical Android/iOS and screen-reader acceptance, photography/logo usage rights and real staff images, audited remaining axe minor/moderate, low-end device and reduced-data performance, original 3D/interaction scope review | **No — physical/asset/design signoff open** |

All counts are **separate suite totals**, not a unique-assertion count across the system. CI summaries do not imply every original acceptance criterion was tested. The static axe suite reports no serious/critical findings on its static pages; it is not WCAG certification.

## Work order for the next engineering/release batch

1. **First:** human-review the original acceptance criteria for Features 10–12 line-by-line and distinguish a missing implementation from a hosted/device-only validation. Do not artificially mark a feature complete or regress existing QR/ownership privacy boundaries.
2. **Second:** run consented hosted QA against the separately configured QA project for Auth, private Storage and WebSocket Realtime; use synthetic identities and documents, no production credentials or destructive production migrations. Record exact host, test data class, tested commit and results without tokens.
3. **Third:** close functional gaps that require actual code: validated identity card/QR presentation, clinical upload safety, recovery/reminder workflows and clinically truthful queue expectations. Preserve owner/staff role restrictions and emergency availability warnings.
4. **Fourth:** complete veterinarian/real-provider onboarding checks, provider and model/legal approvals, dependency review, device testing and backup/restore tabletop plus disposable restore rehearsal.
5. **Finally:** re-run consolidated exact-SHA QA and conduct independent release approval. **Do not deploy or merge as a substitute for evidence.**

## Release invariants

- **9/19 recorded engineering milestones, 0/19 production certified**, pending original-criteria signoff.
- Production `main` and production Supabase `fkktmbffvwyhgcbppwtv` are out of scope; do not migrate or deploy.
- Keep draft [PR #9](https://github.com/Veganfarmhealth/health/pull/9) unmerged and not ready-for-review.
- No real patient records in QA, no paid services or model inference without specific prior authorization.
- Free appointment booking, no advance, no platform fee or commission, and clinic-direct payment remain unchanged.
- New changes to this document create a **new SHA**; the successful #50970744726 run attests only to the earlier source SHA above. A later document-only commit is not independently certified until its workflows complete.

## Features 10–11 sprint (pending new CI)
Baseline [integrated QA #51024260646](https://github.com/Veganfarmhealth/health/actions/runs/51024260646) passed at `027635556f6fb403c6b288742212658fab799962`. New account-bound staff invitation and late camera cancellation changes require exact-head testing. No hosted or physical device acceptance claimed. Tracker unchanged.

## Features 12 and 16 — 22 December accelerated sprint

- Source commit [d353aba](https://github.com/Veganfarmhealth/health/commit/d353aba2ca978684877ff737a75dc7f0682ee7e7): downloadable opaque private QR card, session-checked printing, concurrent first identity issuance and same-check-in queue registration assertions, competing same-version transitions, priority ordering. New assertions pending exact-source CI.
- Prior source [6049558](https://github.com/Veganfarmhealth/health/commit/6049558a90927d2062977ae8630992ae3718ef60): dedicated Feature 12 [51063949104](https://github.com/Veganfarmhealth/health/actions/runs/51063949104) passed, job 157667228316 logs confirm 36 database and 18 authenticated Chromium assertions. Not evidence for later source.
- Latest source workflows: [51064825503](https://github.com/Veganfarmhealth/health/actions/runs/51064825503), [51064825504](https://github.com/Veganfarmhealth/health/actions/runs/51064825504), [51064825543](https://github.com/Veganfarmhealth/health/actions/runs/51064825543); final conclusions pending at recording.
- Hosted QA xwydripnpvjjdywhjjag read-only schema probe found animal_health_ids, animal_identity_photos, clinic_queue_entries and clear_animal_identity_photo_if_path(uuid,text) absent. Prerequisite chain must be reviewed; no hosted migration executed. No physical device or production acceptance.
- Remaining: medical consent integration, optional microchip, caregiver/transfer acceptance, automatic queue registration, additional lifecycle states, role-specific clinical priority, call-next and reliable waiting metrics. No fabricated ETA or verification.
- Recorded milestones remain 9/19; production certified 0/19. Main b82d8128 and draft unmerged PR #9 preserved.
