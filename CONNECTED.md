# RaktSetu account workspace

Set `RAKTSETU_MODE=connected` for the shared account workspace. Sign in from the role picker to use PostgreSQL-backed requests, invitations and stock observations. Requesters use an on-screen, single-use training OTP in their browser or signed Android app. The same installation keeps access to its own training requests while its device cookie is valid. Donors can register with email and password. Hospital and blood-centre staff share the institution dashboard and retain their assigned permissions. Sample data is available separately at `/demo?mode=accounts`.

| Workspace | Actions |
| --- | --- |
| Requester | Speak, type or paste a request, confirm the extracted details and follow its status. |
| Donor | Set donation preferences and consent, accept or decline an invitation, or withdraw an active response. |
| Institution | Clinical staff compare the request with the requisition. Blood centre staff coordinate opted-in donors and record outcomes. Institution administrators manage their staff and outreach settings. |
| Platform administrator | Add training institutions, issue role-specific staff invitations and suspend institution access. |

The account workspace operates on training data. The public **Demo** runs independently of accounts and records. Donor messages appear in the app. External SMS, WhatsApp and push delivery require a connected provider. Staff invitation codes are shown to the administrator for private delivery.

## Local setup

1. Copy `.env.example` to `.env.local` and set `RAKTSETU_MODE=connected`. Leave the origin set to `http://localhost:3000` and use that address in the browser.
2. Choose the first administrator's email. Generate a private random code and its hash with the command below. Save the hash as `RAKTSETU_BOOTSTRAP_ADMIN_CODE_HASH` and the email as `RAKTSETU_BOOTSTRAP_ADMIN_EMAIL`.
3. Run `npm run dev`. At `/signin?mode=invite`, enter the email, private code and an account password. After activation, remove the bootstrap hash from the runtime configuration.
4. In the admin dashboard, create a training institution and invite a hospital verifier and blood centre coordinator. Staff invitations are single-use, expire after 24 hours and can be redeemed only with the assigned email.

```powershell
node -e "const c=require('node:crypto');const code=c.randomBytes(32).toString('base64url');console.log(code);console.log(c.createHash('sha256').update(code).digest('hex'))"
```

Hosted deployments require a bare HTTPS origin and a direct PostgreSQL connection configured as `RAKTSETU_DATABASE_URL` or `RAKTSETU_DATABASE_DATABASE_URL_UNPOOLED` through the project's Neon integration. Connected mode uses a separate `raktsetu_connected` schema, with no sandbox users. Use synthetic records until institutional onboarding, privacy review, account recovery and external delivery are ready. If all administrator access is lost, an authorized database operator is required for recovery.

## Voice fallback

Use **Tap to speak** for device or browser speech recognition. The agent asks for each missing detail and reads the question aloud when speech output is available. Type or paste an answer, use Wispr Flow, or enter the fields manually. The reviewer must confirm the blood group, component, quantity, institution and deadline in every path. Voice-note uploads require the optional speech provider.
