# Search progress — 2026-12-18

- [x] Inspect homepage, search script and live clinic schema (services/species arrays and published flag).
- [x] Allow service-only searches; guard asynchronous search results against newer searches or location edits. Commit `2b4d80b3e5d39e246479c1692b578133d00b5748`.
- [x] Re-fetch committed source and check guard and service condition.
- [ ] Browser regression testing, including rapid edits, GPS and service-only searches; source checks are not runtime tests.
- [ ] Deployment verification: push workflow lookup returned no runs.
- [ ] Species filter, pagination, doctor verification/photos, appointment availability, private records and remaining production requirements.

No database mutations or paid services enabled. Free booking; consultation paid directly to clinic. Voice deferred.
