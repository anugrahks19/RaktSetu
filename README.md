
# RaktSetu

**One Voice. A Bridge to Life.**

RaktSetu is a voice-first blood request coordination sandbox for the Scaler × Wispr Flow hackathon. Families can turn a spoken, typed or forwarded request into a reviewed record. The assigned hospital verifies the requisition. Blood bank staff then coordinate consenting donors and enter confirmed units. Shared links show current status and reveal clinical fields after verification.

The [public website](https://raktsetu-pilot-s9z2x8.vercel.app/) and Android release open to **Tap to speak**. Use the microphone for built-in speech recognition or open **Dictate with Wispr Flow** for the Flow transcript field. Both paths lead to an editable RaktGuard review on the device. **Demo** opens an isolated synthetic case with the verification, donor and fulfillment steps. Live coordination opens when verified institutional partners are available.

## Run locally

Install Node.js 24 and run from the project directory.

~~~sh
npm ci
npm run dev
~~~

Open [RaktSetu on localhost](http://localhost:3000). Select **Demo roles** in the footer and choose **Patient attendant**. Return to the home page, select **Try a demo voice request**, and follow the [demonstration script](DEMO_SCRIPT.md).

The embedded PostgreSQL sandbox persists in `.raktsetu/`. Synthetic hospitals and accounts initialize automatically. The browser microphone requires consent and browser speech support. Manual fields, pasted text and a synthetic transcript are available locally. Voice-note upload uses an optional Sarvam key with explicit consent.

See [Android installation](ANDROID.md) for the public release and the development build.

## Routes

| Route | Purpose |
|---|---|
| `/`, `/request/new`, `/request/new?mode=upload` | Voice, typed and forwarded intake |
| `/requests`, `/requests/[id]` | Request tracking, staff verification and fulfillment |
| `/share#<token>` | Minimal live request status |
| `/donor`, `/notifications` | Donor availability, consent and response |
| `/volunteer` | Volunteer interest and withdrawal |
| `/institution`, `/stock` | Institutional queues, metrics and stock |
| `/organization#subscription`, `/platform` | Organization settings, staff, plans and platform controls |
| `/signin`, `/demo`, `/profile`, `/help` | Accounts, role switching, privacy and emergency guidance |
| `/api/health`, `/api/ready` | Liveness and database readiness |

## Verification

~~~sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit
~~~

The browser suite starts the production build with an isolated embedded database. Set `PLAYWRIGHT_CHANNEL=chrome` when using installed Chrome. Test database URLs must point to a fresh synthetic database. The [validation report](TEST_REPORT.md) records executed checks and measurements.

## Engineering and launch

- [Requirements and backlog](PRODUCT_REQUIREMENTS.md), [architecture](ARCHITECTURE.md), [database and lifecycle](DATABASE_SCHEMA.md)
- [Pre-mortem](PREMORTEM.md), [threat model](THREAT_MODEL.md), [security](SECURITY.md), [privacy](PRIVACY.md)
- [Deployment and recovery](DEPLOYMENT.md), [business model](BUSINESS_MODEL.md), [test plan](TEST_PLAN.md)
- [Feature status and limitations](KNOWN_LIMITATIONS.md), [production readiness](PRODUCTION_READINESS.md)
- [Delivery report](DELIVERY_REPORT.md)
- [Independent audit and regression evidence](AUDIT_REPORT.md)

Use synthetic data in the sandbox. Real clinical coordination requires an authorized launch and independent validation.
