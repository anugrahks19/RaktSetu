# Threat model

Assets include identities, request details, staff privileges, share tokens, stock observations and operational audit events. Trust boundaries are the browser, the same-origin API, private database, optional speech vendors, optional notification vendors and unauthenticated public views. All browser and provider inputs are untrusted.

| Threat | Required control | Residual risk |
|---|---|---|
| Disclosure through links, caches or logs | Narrow share projection, digest storage, expiry, revocation, no referrer and no-store | A recipient can copy the visible details |
| Request tampering or cross-tenant access | Session identity, role policy, scoped SQL and request locks | Database operator access requires independent controls |
| Account or staff impersonation | Password hashing, rate limits, session expiry and reset on staff change | Production contact verification and MFA require providers |
| CSRF, injection or unsafe scripts | Same-origin mutations, typed body limits, bound SQL and CSP | Browser or dependency compromise |
| Audio abuse and service exhaustion | Bounded uploads, file signatures, timeouts and quotas | Full media decoding requires an approved provider |
| Falsified requisitions or outcomes | Institutional scope, explicit evidence and event trail | Evidence requires human verification |
| Unauthorized outreach | Explicit consent, matching policy, delivery caps and terminal-state closure | Human off-platform communication |

Evaluate denial of service, abuse response, provider agreements, infrastructure backups and institutional onboarding before a clinical pilot.
