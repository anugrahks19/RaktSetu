# Database and request lifecycle

| Area | Records |
|---|---|
| Identity | Organizations, users, hashed sessions and rate-limit counters |
| Coordination | Requests, duplicate links, audit events and idempotent operations |
| Visibility | Hashed share tokens scoped to one request with expiry and revocation |
| Donors | Opt-in profiles, invitations, responses and outbox events |
| Institutions | Availability observations, staff memberships, settings and plan entitlements |

Requests persist the attendant and hospital references, group, component, units, deadline, language, source, urgency, the explicitly confirmed field list, verification evidence, lifecycle timestamps and fulfilled units. Database guards validate transitions, verifier scope and outcome ledger totals. Contact verification and clinical verification are separate.

Clinical verification seals the requisition fields, provenance and deadline. Outcome rows are append-only. The normalized outcome reference is unique to the institution for new writes, and the ledger entry and request count commit together. The migration preserves historical events for operator review. Cross-family similarity is visible to the assigned institution, while a family only sees duplicate hints for its own records.

| Transition | Actor and evidence |
|---|---|
| Draft → awaiting user confirmation | Attendant reviews captured values |
| Awaiting user confirmation → awaiting clinical verification | Attendant affirms complete current read-back |
| Awaiting clinical verification → verified or rejected | Hospital coordinator at assigned hospital cites requisition |
| Verified → checking availability or coordinating donors | Scoped coordinator |
| Verified or coordinating → partially fulfilled or fulfilled | Scoped institutional coordinator cites a unique outcome reference and records units |
| Active → cancelled | Owner or authorized hospital coordinator |
| Active → expired | System clock crosses deadline |

Use row locks and idempotency on mutations. Withdrawals change donor response only. Closing recruitment invalidates pending invitations and outbox entries. Public status can remain visible for the lifetime of an active share token. Draft review can remain transient until explicit submission.
