
# Validation report

This report records the initial delivery. See the [independent audit](AUDIT_REPORT.md) for the latest verification and regression results.

Executed on Windows with Node.js 24.12.0. Browser validation used Playwright Chromium and the optimized production build in an isolated sandbox.

| Check | Result |
|---|---|
| ESLint and strict TypeScript | Passed |
| Unit and embedded PostgreSQL integration suite | 12 passed |
| External PostgreSQL 17.12 UTF8 integration suite | 5 passed |
| Browser journeys | 6 passed |
| Automated accessibility | Zero axe violations on the 320px home and request review in the selected WCAG A and AA rules |
| Responsive and keyboard checks | Home and review fit the 320px viewport. Skip link received keyboard focus. Desktop at 1440px and mobile screenshots inspected |
| Production build | Passed |
| Clinical runtime gate | Unsupported clinical mode exited with code 78 |
| Persistence | Separate seed and production server processes reopened a completed synthetic request from disk |
| Dependency audit | npm audit reported zero vulnerabilities |
| Source scan | No matches for the scanned private-key and provider-token patterns |
| Compose and CI definitions | YAML parsed. Docker was unavailable on this host |

The browser suite exercised controlled Malayalam-English speech, component and exact IST deadline clarification, hospital verification, dated stock, donor acceptance, partial and full fulfillment, recruitment closure, and live sharing through revocation. Additional cases covered contradictory and stale appeals, microphone denial, typed fallback, sign-in draft restoration, cancellation, request expiry, volunteer role separation, organization entitlement and unauthorized operations.

The database tests exercised tenant scope, throttling, idempotent retries, concurrent outcome accounting, request change confirmation, database-level verification and outcome constraints, outbox closure, opt-out, share revocation and staff session invalidation. Native PostgreSQL testing exposed that the Windows default cluster encoding could drop regional scripts. The adapter now requires UTF8 and the Compose bootstrap selects it explicitly.

## Local performance

Ran 120 requests to /api/extract at eight concurrent clients after five warm-up requests. The optimized localhost server and embedded database handled the deterministic synthetic transcript with zero failures. Observed p50 was 30.12 ms, p95 was 54.80 ms, maximum was 58.40 ms and throughput was 243.75 requests per second in that run.

One 1440px Chromium navigation on the same localhost setup reached DOMContentLoaded in 177 ms and the load event in 328 ms. These observations cover synthetic local traffic. Network latency, actual speech-provider response times and multi-instance worker throughput require separate benchmarks.

## Remaining verification

Live microphone quality across regional accents, remote Sarvam calls, real notifications, payment webhooks, full screen-reader conformance, Docker runtime, hosted CI and deployment, restore drills and independent security review were not executed. See the production readiness and feature status documents for the required accounts, authorizations and launch decisions.
