# Test plan

Use isolated synthetic data. Unit tests exercise extraction, grouping ambiguity, deadline normalization, state and entitlement policies. Database tests exercise authorization, concurrent fulfillment, duplicate submissions, session expiry, notification replay, tenant filters, sharing and revocation. Browser tests walk through mock speech, clarification and confirmation, institutional review, donor action, partial and full outcome, share updates, cancellation, expiry and administration.

Run keyboard and automated axe checks against the critical entry and review screens. Test mobile at 320px and a desktop viewport. Measure synthetic localhost API latency with a bounded workload. Keep recorded metrics separate from goals. Live speech, authorized messaging, external PostgreSQL and production deployment require separate test entries and evidence.
