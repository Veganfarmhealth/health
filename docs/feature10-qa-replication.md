# Feature 10 Stage 6E — QA replication

31 production migration names replayed successfully into isolated QA project xwydripnpvjjdywhjjag. Production was read-only. QA migration timestamps differ. The owner assignment email was replaced with qa-owner@example.invalid; no QA identity was provisioned.

Catalog counts match: 27 tables, 452 columns, 60 policies, 29 functions, 9 views, 46 indexes, 2 storage buckets. Definition fingerprints match for policies, functions (normalizing owner email), views, indexes and constraints. Grants, triggers and full column definitions still require detailed comparison.

QA advisor: one admin_users RLS-no-policy informational finding and five authenticated SECURITY DEFINER RPC warnings. No genuine authenticated browser tests have been executed. Feature 10 remains uncertified; Feature 11 must not start.
