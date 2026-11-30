
# RaktSetu delivery report

The local sandbox implements the family request, clinical verification, donor coordination and institutional fulfillment journey. Voice intake and forwarded-text extraction produce an editable draft. RaktGuard holds unresolved fields for clarification. The attendant confirms the reviewed fields. Authorized hospital staff verify the requisition. Donor responses remain separate from the institutional unit ledger. The shared link shows the current state and expires or can be revoked.

The Next.js App Router serves the mobile UI and JSON API. Strict TypeScript, Zod validation and role-scoped services run over PostgreSQL SQL. The default filesystem-backed PGlite database needs one process. The node-postgres path supports a separate UTF8 database. Versioned migrations define institutions, identities, sessions, requests, audit events, stock, donor invitations, outbox records, outcomes and hashed share tokens. The database guards transitions and fulfillment totals.

Run npm ci and npm run dev, then open localhost:3000. Select **Demo roles** and **Patient attendant**. **Try a demo voice request** loads the synthetic code-mixed example. The demo script walks through staff and donor roles. The production build of the sandbox starts with npm run build and npm start. Docker and CI configuration are provided for repeatable validation.

- [Application routes, setup and test commands](README.md)
- [Database schema and transition rules](DATABASE_SCHEMA.md)
- [Environment, deployment, monitoring and rollback](DEPLOYMENT.md)
- [Demonstration scenario](DEMO_SCRIPT.md)
- [Test results, build, security scan and performance measurements](TEST_REPORT.md)
- [Pre-mortem and mitigations](PREMORTEM.md)
- [Feature-by-feature classification and remaining gaps](KNOWN_LIMITATIONS.md)
- [Institutions, providers and launch gates](PRODUCTION_READINESS.md)

Hospital identities, stock and donor communication are synthetic in this delivery. The sandbox rejects clinical runtime mode. Prioritize live consented speech evaluation, licensed institutional agreements, contact verification, audited data boundaries, provider access, restoration exercises and an independently assessed clinical pilot.
