
# Feature status

| Feature | Classification | Notes |
|---|---|---|
| Voice intake, clarification, strict review and manual fallback | Implemented and tested | Browser workflow exercised with controlled speech. Live language quality remains unverified |
| WAV ingestion and external speech adapter | Implemented but not fully tested | Tested content and duration bounds with a controlled adapter. Sarvam credentials and consented live samples are needed |
| Typed requests, forwarded-text review and stale/conflict handling | Implemented and tested | Deterministic supported vocabulary. Unsupported or unclear fields require manual review |
| Family tracking, cancellation, expiration and scoped share links | Implemented and tested | Shared links use a fragment and are revocable |
| Request changes, duplicate confirmation and database protections | Implemented and tested | Changes before clinical verification require renewed confirmation. Cancel and replace a verified requisition to correct it |
| Staff verification, coordination and fulfillment | Sandbox implementation | Synthetic institutions and in-app steps verified end to end |
| Donor preferences, invitations, response and withdrawal | Sandbox implementation | Approximate city-based distance and outreach caps. No eligibility judgment or external delivery |
| Volunteer interest registration | Sandbox implementation | Community members can opt in or withdraw. Staff permissions require separate provisioned identities |
| Organization administration, metrics and plan entitlement | Sandbox implementation | Existing staff role and access controls. Aggregate metrics and CSV are database-derived |
| Institution stock | Sandbox implementation | Dated synthetic observations and stale indicators. The licensed provider must confirm real availability |
| Real e-RaktKosh, hospital onboarding, contact OTP and external notifications | Blocked | Requires institutional agreements, provider access, verified operator identities and appropriate consent |
| Live payments and webhooks | Blocked | Requires provider credentials and approved billing flow |
| LLM extraction | Not implemented | Validated deterministic extraction handles supported phrases. There is no generative action path |
| Media formats beyond PCM WAV, native inbound share target and real provider audio testing | Not implemented | Typed forwarded intake and native outbound sharing are available |
| Full translation, staff onboarding, clinical audit retention and database RLS | Not implemented | Intake prompts and review are localized. Staff pages and some errors are English. SQL and API enforce current scope |
| Full offline PWA and clinical launch | Blocked | Manifest is available. Private data is never cached by a service worker. Clinical release requires the production readiness gates |

Priorities are a consented regional speech evaluation, licensed institutional pilot agreements, live provider verification, and independent privacy, security and operational review.
