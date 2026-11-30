
# Deployment and operations

## Configuration

| Variable | Default and scope |
|---|---|
| RAKTSETU_MODE | sandbox for private or local testing. showcase for public intake and an isolated interactive demo |
| RAKTSETU_ORIGIN | http://localhost:3000. Exact trusted origin for mutations, and HTTPS for other hosts |
| RAKTSETU_DATA_DIR | .raktsetu. Single-process PGlite filesystem directory. Use memory:// only for isolated tests |
| RAKTSETU_DATABASE_URL | Optional explicit node-postgres connection for a dedicated UTF8 sandbox database. Use a private network and verify TLS for managed connections |
| RAKTSETU_DATABASE_DATABASE_URL | Neon Marketplace pooled connection injected with the RAKTSETU_DATABASE prefix. Read only in private pilot mode and configured to verify TLS and the server hostname |
| RAKTSETU_GATEWAY_TOKEN | Required for a non-loopback origin using an external gateway. Supply a random 43–128 character base64url value to the server and gateway |
| RAKTSETU_PILOT_PASSWORD | Alternative private access for a hosted synthetic pilot. Requires HTTPS, an explicit PostgreSQL database, and a random 43–128 character base64url passphrase |
| SARVAM_API_KEY | Optional server-only credential for consented synthetic PCM WAV uploads |
| PORT | Web server port when running the container |
| TEST_DATABASE_URL | Optional fresh external PostgreSQL database for integration tests |
| TEST_AUDIT_DATABASE_URL | Optional second fresh PostgreSQL database for the audit regression suite |
| LOAD_ORIGIN | Loopback HTTP origin for bounded synthetic load |

For local overrides, copy .env.example to .env.local and set the origin to match the server address. Restart after changing configuration. The browser and worker must use the intended database. Embedded mode supports one web process per data directory.

## Public workspace

Set RAKTSETU_MODE to showcase for both build and runtime and set RAKTSETU_ORIGIN to the deployed HTTPS origin. The site opens without a shared password. Intake checks happen on-device, and **Demo** uses in-memory sample data per visitor. The coordination API and database access are disabled in this mode.

Verify anonymous access to the homepage and demo, a request review with no coordination API calls, and a 404 response from the demo-role sign-in and clinical mutation APIs. Use the sandbox mode behind private access for the full internal workflow tests.

## Production build of the sandbox

~~~sh
npm ci
npm run build
npm start
~~~

For Docker with a private PostgreSQL service, run Docker Compose.

~~~sh
docker compose up --build
~~~

Compose publishes the sandbox on loopback and uses local-only PostgreSQL credentials. The Dockerfile runs the optimized Next.js server as a non-root user. For an existing sandbox, set RAKTSETU_DATABASE_URL to its existing dedicated database URL. An inherited generic DATABASE_URL alone stops startup rather than initiating migrations.

Remote sandbox access requires HTTPS and authentication. For an external gateway deployment, have the gateway preserve the public Host, replace any client-supplied X-RaktSetu-Gateway header with the configured secret on upstream requests, and block direct application ingress. The API verifies the host and gateway proof on each request. Liveness and readiness expose only service state. Keep the gateway secret server-side and rotate it with the gateway configuration.

For a hosted synthetic pilot using the built-in gate, set RAKTSETU_MODE to sandbox, RAKTSETU_ORIGIN to the final HTTPS address, RAKTSETU_PILOT_PASSWORD to a fresh random passphrase, and RAKTSETU_DATABASE_URL to a dedicated PostgreSQL database. Share the passphrase privately with invited testers. HTTP Basic uses the username pilot. Keep the passphrase and database credentials in the hosting project's secret store. Verify that anonymous page and API requests receive HTTP 401, test that the application works with the correct password, and confirm that the readiness check succeeds. This mode supports the Android release without separate server setup on the phone.

Keep requests, logs, seed accounts and provider credentials in dedicated synthetic environments. Check permissions on existing data directories and backup copies. Newly created PGlite directories use owner-only mode where the OS supports it.

The web process applies versioned migrations under an advisory transaction lock. The app seeds the sandbox on initial use. Use npm run seed with the web process stopped in embedded mode. npm run worker is an optional maintenance process for a PostgreSQL-backed sandbox, which expires requests and processes simulated in-app delivery. Embedded mode runs the corresponding maintenance on relevant reads and the platform maintenance action.

## Monitoring and recovery

Use /api/health for liveness and /api/ready for database readiness. Monitor status codes, latency, memory, connection saturation, database storage, backup age, and pending outbox age. Keep log fields limited to event types and request metadata without credentials, transcripts, or share secrets. Apply short ingress timeouts, request limits, TLS and per-client edge throttles on a remote gateway.

For PGlite, stop the app and copy the entire data directory. Restore to a distinct path with the same application and PGlite versions, then verify readiness, request counts and share revocation. For PostgreSQL, enable staged backups with managed point-in-time recovery or encrypted pg_dump snapshots. Restore to a new isolated database and reconcile request totals, outcomes, audit events and pending notifications. Verify restore before changing traffic. Record recovery time and data loss against agreed objectives.

Roll back using an earlier tested image only after checking schema compatibility. For a backward-incompatible migration, suspend writes, restore the preceding backup in isolation, reconcile intervening changes, and switch back after verification. Keep provider credentials and lab data isolated. Use a separately reviewed migration role and restricted runtime grants before clinical production.

- [Next.js self-hosting guidance](https://nextjs.org/docs/app/guides/self-hosting)
- [PGlite filesystem documentation](https://pglite.dev/docs/filesystems)
- [Sarvam speech-to-text REST contract](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api)
