
# Security

Password authentication uses scrypt with unique salts. Session tokens contain 256 bits of randomness, expire in eight hours and are stored as SHA-256 digests. Cookies are HttpOnly and SameSite Strict, with Secure on HTTPS. Authentication uses durable global and account-level limits. Public registration supports attendant and donor roles. Staff roles are synthetic provisioned identities. Changes to staff permissions revoke sessions.

Every mutation verifies the configured Origin. API handlers validate schemas and cap body sizes, bind SQL parameters, scope request queries by owner or institution, and use row locks for state transitions. The database validates medical code enums, tenant relationships, verifier role and fulfillment ledger consistency. Volunteer access uses a narrow projection. The platform administrator uses institution controls without browse access to individual requests.

Public link secrets use URL fragments and are sent in a bounded JSON body to the status endpoint. Only digests are persisted. Links expire after seven days and can be revoked. Unverified clinical fields are withheld. API results are private and use no-store. The web shell sets CSP, framing, referrer and media-use headers. The sandbox CSP currently allows inline scripts required by the Next.js shell. Nonce-based CSP and least-privilege database roles are clinical rollout work.

Run npm audit after dependency changes and keep lockfile review in CI. Use only synthetic files and never publish the sandbox unprotected. Before clinical use, add approved contact verification, MFA, per-client gateway limiting, production RLS or equivalent database boundary, incident playbooks, immutable audit retention and external security review. The outbox has no real delivery driver in the sandbox.
