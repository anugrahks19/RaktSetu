# Architecture

Next.js App Router with React and strict TypeScript serves the mobile web UI and same-origin API. A modular server layer handles identity, request coordination, availability and operations. The domain uses deterministic extraction and validation. Browser speech is an optional provider. Audio uploads and external providers use explicitly configured adapters. A provider result supplies draft input only.

Local development uses filesystem-backed PGlite with PostgreSQL SQL semantics and one server process. A node-postgres connector supports a separate PostgreSQL database for multi-process environments. Database migrations establish constraints, indexes and scoped statements. Session tokens are opaque and stored as digests. The public response uses a deliberate projection and no cache. Both interactive and automated validations use isolated sandbox data.

Transactions serialize request updates, lock the acting account and persist accompanying audit events. Database-backed rate limits and idempotency survive browser retries. Notification outbox entries use uniqueness, expiry checks and bounded retries. The sandbox is isolated from external delivery. No service worker caches request data.

Use UTC timestamps in storage and IST in the coordination interface. Keep voice and transcript buffers transient. Production clinical operation stays gated pending institutional, regulatory and security review.
