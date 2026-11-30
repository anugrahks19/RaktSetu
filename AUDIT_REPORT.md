
# Independent RaktSetu audit

30 November 2026

RaktSetu remains a synthetic sandbox. I found no P0 defect in the exercised sandbox configuration. The pre-remediation audit found P1 failures in clinical parsing, fulfillment accounting, request privacy, session revocation, outreach closure, and deployment isolation. The findings below distinguish direct baseline observations from source-confirmed behavior. Reproduction uses synthetic fixtures and ordinary app workflows.

The audit reviewed the Next.js API dispatcher and all service modules, every migration, the browser routes and control handlers, the voice adapter, runtime configuration, Docker and CI definitions, and the existing test assertions. The pre-change unit and integration suite passed 12 tests. Targeted baseline checks still returned incorrect exact quantities, accepted an institution receipt on two requests, exposed a duplicate to another family, returned outstanding units on a cancelled share, and accepted an in-flight mutation after the session had been revoked.

## P1 High

### A01. Remote demo roles and database configuration lacked an app-level boundary

**Location.** `src/server/db.ts:16`, `src/app/api/[...path]/route.ts:111`, `src/server/auth.ts:147`, `compose.yaml`.

**Reproduction and evidence.** Evaluate startup settings for a non-loopback HTTPS sandbox without private gateway proof. The baseline accepted that configuration. The demo sign-in branch issued shared role sessions according to the selected role, and the database driver consumed a generic inherited database URL.

**Expected and root cause.** A remote sandbox must require verified private ingress before any data API runs. Migration startup must explicitly select the dedicated sandbox database. HTTPS was the only remote application check, and the database driver shared a general-purpose environment variable.

**Fix and regression.** Require a server-side private gateway token and the configured Host for remote data APIs. Require the explicit RaktSetu database setting when an inherited generic URL is present. Regression `tests/audit.test.ts` checks absent proof, wrong Host, correct proof and ambiguous database configuration. Existing dedicated databases remain in place. Operators must opt in with the renamed setting.

### A02. Revoked sessions could still commit writes, and demo identities were loosely matched

**Location.** `src/server/auth.ts:57`, `:72`, `:86`, `:99`, `:147`, `src/app/api/[...path]/route.ts:119`.

**Reproduction and evidence.** Resolve a synthetic session, revoke it, and proceed with a request already holding its authenticated identity. The baseline committed a new request. Source review also found that normal registration accepted the demo email namespace and demo sign-in looked up by email and active flag. The lookup could return a misleading success for a suspended organization.

**Expected and root cause.** A mutation must confirm that its session is still live under the same transaction as the write. Shared demo roles must match a seeded identity, an active organization and the requested role. The mutation lock rechecked user attributes and skipped the session row. Identity matching used an email alone.

**Fix and regression.** Recheck and lock the bound session under the mutation transaction, reserve demo emails, bind demo roles to exact seeded IDs, block deletion of demo accounts, and keep the current session when a role switch fails. Regressions cover a revoked in-flight mutation, reserved registration, shared deletion, suspended role sign-in and preservation of the original session. `tests/audit.test.ts`, `tests/browser/audit.spec.ts`.

### A03. Ambiguous and negated speech became exact clinical fields

**Location.** `src/lib/raktguard.ts:40`, `:59`, `src/components/intake.tsx:130`.

**Reproduction and evidence.** Run synthetic phrases through extraction. The baseline inferred 1 for “twenty one units,” 2 for “1 or 2 units,” 3 for “2 to 3 units,” and selected plasma from “no plasma.” Source review found that anchored correction could retain an old deadline after a new relative date.

**Expected and root cause.** Ranges, negations and quantities without a clear exact value must remain unresolved. Newly stated ambiguous deadlines must clear an existing candidate. The parser captured the token nearest “units,” treated mentions as assertions, and carried prior values forward when it found no new exact date.

**Fix and regression.** Reject recognized compound, approximate and range conditions, handle negation in supported scripts, require hospital alias boundaries, and clear stale or revised ambiguous values. Test the observed failures and positive Hindi, Malayalam and English inputs. The browser mock still completes the valid spoken workflow. `tests/audit.test.ts`, `tests/unit.test.ts`, `tests/browser/journeys.spec.ts`.

### A04. A single institutional outcome could be counted twice

**Location.** `src/server/coordination.ts:156`, `:188`, `db/007_clinical_integrity.sql:52`, `:60`, `:99`.

**Reproduction and evidence.** Record the same synthetic receipt on two verified requests assigned to one institution. Both baseline calls succeeded and both requests moved to partial fulfillment. Source review found that the original database checked the ledger only when the total changed on the request row.

**Expected and root cause.** One institutional receipt applies once, even across different request IDs, retries, capitalization or spacing. The ledger and total must commit together. Receipt uniqueness was request-scoped, and the ledger lacked an independent append and commit check.

**Fix and regression.** Normalize receipts, serialize receipt claims by institution, validate the recording actor and request, prohibit ledger edits, and enforce the ledger total at commit. No historical receipts were deleted or rewritten. Concurrent receipt claims on two requests now commit exactly once. Tests also cover unsupported ledger inserts, edits and direct aggregate changes. `tests/audit.test.ts`, `tests/database.test.ts`.

### A05. Critical clinical provenance could diverge from the reviewed record

**Location.** `src/server/coordination.ts:205`, `:220`, `db/007_clinical_integrity.sql:2`.

**Reproduction and evidence.** Try to change a deadline after clinical verification in the database fixture. The baseline accepted the change. Also inspect a forwarded request edit: the authorization check consumed the submitted source, while the update preserved the original stored source. That mismatch allowed the original forwarded attestation requirement to be dropped during an edit.

**Expected and root cause.** Edits must preserve provenance and renew the appropriate attestation. Verified fields and deadlines must be immutable. Request creation must start in the unverified state. The old sealed column set omitted deadline and provenance, and edit authorization consulted freely supplied metadata.

**Fix and regression.** Validate stored source and language, seal verified fields and the deadline, require the correct initial state, and persist verification evidence and verified status in the same statement. Direct database checks and forwarded-edit regressions verify that the reviewed record is preserved. `tests/audit.test.ts`, `tests/database.test.ts`.

### A06. A duplicate response disclosed another family’s request

**Location.** `src/server/coordination.ts:55`, `:63`, `:102`, `db/007_clinical_integrity.sql:56`.

**Reproduction and evidence.** Submit matching synthetic requisitions from two separate family accounts. The baseline returned a duplicate warning to the second family. When quantity alone changed, the same matcher did not flag that similarity.

**Expected and root cause.** Families should see warnings about their own submissions. Assigned staff should see potential similarities within their institution. Quantity alone should not prevent a duplicate hint. The original response used tenant-wide matches as the family-facing decision, and the matcher required identical quantity.

**Fix and regression.** Preserve institutional similarity links, show family warnings and counts only for that caller’s own records, remove the owner identifier from request projections, and match across unit variations in the same time window. Regression verifies cross-family concealment, same-owner warning and cross-institution denial. `tests/audit.test.ts`, `tests/browser/audit.spec.ts`.

### A07. Cancelled and elapsed requests could still look actionable

**Location.** `src/server/coordination.ts:20`, `:86`, `:130`, `:247`, `src/components/requests.tsx:239`.

**Reproduction and evidence.** Cancel a verified request with a public link and reopen it. The baseline returned the cancelled status alongside the blood group, component and a nonzero outstanding quantity. The list and metrics also depended on the expiry sweep, which intentionally stops at 100 records per batch.

**Expected and root cause.** Closed public statuses must never advertise a requirement. A read must show expiry once the deadline passes, even while maintenance remains behind. The public projection used verification as its only detail gate, and some read queries returned stored status directly.

**Fix and regression.** Hide quantities and clinical fields for cancelled, rejected and expired public records. Project elapsed status independently of maintenance and exclude elapsed work from active counts. An isolated backlog test inserted 350 elapsed fixtures, verified that 250 remained unswept and required returned rows to show expired. The browser verifies the cancelled message and absence of the units and donor action. `tests/audit.test.ts`, `tests/browser/audit.spec.ts`.

### A08. Outreach could remain actionable after preferences changed

**Location.** `src/server/operations.ts:47`, `:68`, `:95`, `:133`, `src/server/coordination.ts:141`, `:181`, `src/components/requests.tsx:121`.

**Reproduction and evidence.** Inspect an active invitation after changing donor group, radius, or institutional outreach. The original preference update only withdrew invitations on consent or availability changes. The response path checked a subset of eligibility. Pressing invite with zero recipients still advanced the request and used a generic success message.

**Expected and root cause.** Matching, response, presentation and queued delivery must share eligibility rules. A disabled organization must not accept new responses. No-recipient outreach must report a zero count and leave the coordination stage unchanged. The same eligibility policy had been implemented differently across these paths.

**Fix and regression.** Reuse the same matching expression, close pending work when settings or eligibility change, guard transitions by actor and organization, and display a specific zero-invitation result. Regressions exercise preference and settings changes, a blocked donor staff transition, simulated delivery and zero recipients. `tests/audit.test.ts`, `tests/database.test.ts`, `tests/browser/journeys.spec.ts`.

## P2 Medium

### A09. Stale stock continued to display a unit count

**Location.** `src/server/coordination.ts:266`, `src/components/workspaces.tsx:131`.

**Reproduction and evidence.** Load an observation older than six hours, or leave a previously fresh observation on screen until it ages. The original API calculated a stale flag alongside the unchanged quantity. The UI always rendered the quantity and had no freshness recheck.

**Expected and root cause.** A stale snapshot should prompt a refresh without showing a numerical quantity. The UI treated the warning as an annotation on a still-usable value.

**Fix and regression.** Withhold stale counts at the query, re-evaluate a loaded snapshot as it ages, and add a refresh control. API and browser tests check both server stale and client-aged snapshots. `tests/audit.test.ts`, `tests/browser/audit.spec.ts`.

### A10. The voice upload path over-disclosed file metadata and offered an unavailable action

**Location.** `src/server/voice.ts:8`, `:70`, `src/app/api/[...path]/route.ts:20`, `:144`, `src/components/intake.tsx:254`, `:373`.

**Reproduction and evidence.** Review valid PCM containing an ancillary metadata chunk, then open upload with no vendor credentials. The original adapter passed the entire WAV container and the UI allowed the transcription action even when it could only fail. The original streaming reader had a bytes limit and no application deadline.

**Expected and root cause.** Transmit only necessary audio, reveal unavailability before users upload, and terminate cancelled or stalled requests. Container validation did not sanitize the payload, and the UI lacked a capability check.

**Fix and regression.** Rebuild PCM without ancillary metadata, reject incomplete chunks, limit body read time, propagate cancellation, and present the typed fallback when transcription is disabled. Tests use a synthetic WAV and a mocked vendor to cover metadata removal, abort, malformed input, missing credentials, provider errors and empty transcripts. No real audio was sent. `tests/audit.test.ts`, `tests/unit.test.ts`, `tests/browser/audit.spec.ts`.

### A11. Keyboard navigation and sign-in could lose the active request

**Location.** `src/components/shell.tsx:30`, `src/components/session.tsx:43`, `src/components/signin.tsx:32`, `src/components/requests.tsx:101`, `:239`.

**Reproduction and evidence.** Activate Skip to content on a tokenized public page, or sign in from a protected request detail. The original skip link replaced the token fragment with the main anchor. The detail helper sent the caller to the request list after sign-in.

**Expected and root cause.** Skip navigation should preserve the token. The authenticated caller should return to the authorized request detail. The shared page used the same URL fragment for its bearer token as anchor navigation, and the detail page used a generic return target.

**Fix and regression.** Focus the main landmark without navigating the fragment and allow a validated request ID as an internal return destination. Refresh the browser identity when a hidden or restored tab returns. Browser tests validate keyboard focus, token preservation and return to detail. `tests/browser/audit.spec.ts`.

### A12. Account removal retained donor attributes

**Location.** `src/server/auth.ts:99`, `db/008_remove_deleted_donor_profile.sql:2`, `src/components/workspaces.tsx:211`.

**Reproduction and evidence.** Delete a regular synthetic donor account after receiving an invitation. The original erase code retained the donor row, including group, components and distance, and replaced the city with Kochi. The invitation foreign key targeted the donor profile.

**Expected and root cause.** Delete optional donor and volunteer attributes while retaining a pseudonymous operational history. The old relationship coupled recruitment history to the live preferences.

**Fix and regression.** Link invitations to the pseudonymized account and remove the separate profile. End the session and pending outreach. Scope browser draft restoration, expiry and sign-out cleanup. Regression verifies the profile is absent, invitation history stays consistent and the session is invalid. `tests/audit.test.ts`, `tests/browser/audit.spec.ts`.

### A13. The dashboard advertised actions that could not succeed

**Location.** `src/components/requests.tsx:51`, `:66`, `:195`, `:205`, `src/server/operations.ts:184`.

**Reproduction and evidence.** Open the institutional dashboard as a Starter administrator. The original date filter displayed a CSV link for any organization administrator, while the API denied Starter export. The availability action set a state and performed no external lookup. The reject form selected a reason implicitly.

**Expected and root cause.** Show export only when entitled, label a manually recorded availability action, and require staff intent for terminal rejection. The UI was using role alone for export and overstated a status update.

**Fix and regression.** Gate the button using the organization entitlement, keep server enforcement, relabel availability and add explicit rejection. Browser and database checks cover plan changes, denied export and the staff status action. `tests/browser/journeys.spec.ts`, `tests/database.test.ts`.

### A14. Readiness could give a green signal without the request schema

**Location.** `src/server/db.ts:89`, `src/app/api/[...path]/route.ts:107`, `Dockerfile:14`.

**Reproduction and evidence.** Review a packaged deployment with missing schema files. The original migration loader accepted an empty directory and readiness only queried a constant. Backup recovery also lacked a repository regression.

**Expected and root cause.** Readiness must check usable application storage. A recovery test must reconstruct the app’s essential state independent of a running source. The previous probe only established connection and there was no restore fixture.

**Fix and regression.** Reject an empty migration bundle, check the request schema on readiness, restrict newly created data directories where supported, and add an offline backup and restore regression. The restored copy retained its request and revoked share. `tests/recovery.test.ts`, `tests/browser/audit.spec.ts`.

## Coverage and remaining risks

The route sweep exercises the homepage, both manual and upload modes, help, sign-in, demo role selection, the shared status page, request list and detail, profile, volunteer, donor preferences and invitations, stock, organization, institution and platform screens. It tests navigation, role-aware loads, mobile overflow and automated WCAG A/AA rules. Other browser scenarios exercise account creation, login, logout, deletion, fallback and denied microphone access, clinical confirmation, partial and full fulfillment, cancellation, expiration, subscription edits, availability state, donor response and live sharing. Coverage of every browser system dialog, hardware interaction and UI permutation remains incomplete.

The sample transcript, demo role sessions, stock seed and outbox delivery are intentionally synthetic. The outbox records simulated in-app delivery. There is no external notification transport, stock reconciliation feed, production credentialing, OTP, payment processor or LLM. Extraction uses bounded deterministic rules. Unsupported phrases can still be misunderstood, and real Hindi and Malayalam recognition quality was not measured. The framework manifest was checked. Full offline PWA behavior, native sharing and printing, the actual 112 call, real microphone hardware, native mobile screen readers and a production private gateway were not exercised. [Browser speech support](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [Sarvam REST contract](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api)

Clinical launch remains blocked. External operator scope, least-privilege database roles or RLS, patient-data governance, retention, trusted hospital verification, deployment monitoring, per-client edge throttling, session identity assurance and a cross-institution reconciliation policy still need independent review. The receipt migration leaves historical duplicate or divergent records for operator reconciliation. The stock age cutoff is a product assumption in the sandbox. The backup regression covers a stopped, single-process PGlite copy. Native PostgreSQL integration covers real locking and persistence, while PostgreSQL point-in-time recovery, Docker runtime and hosted CI were not executed. [PostgreSQL locking semantics](https://www.postgresql.org/docs/17/explicit-locking.html)

## Final verification

Validation used Windows, the optimized Next.js build, isolated synthetic PGlite and PostgreSQL 17.12 UTF8 databases, and Playwright Chromium.

| Check | Actual result |
|---|---|
| ESLint and strict TypeScript | Passed |
| `npm test` | 24 passed, including the offline PGlite restore |
| Database and audit suites rerun on PostgreSQL 17.12 UTF8 | 16 passed across two independent databases |
| `npm run build` | Passed |
| `npm run test:e2e` against the production build | 12 passed |
| Mobile and accessibility sweep | 17 user-facing route cases at 320px without document overflow or violations in the selected axe rules |
| Remote gateway simulation on loopback | Missing startup proof exited 78. The protected API returned 403 without gateway proof and 200 with it |
| Existing local sandbox upgrade | Copied the stopped data directory before startup. The upgraded server on port 3000 passed schema readiness and served the new voice capability endpoint |
| Dependency audit | npm audit reported zero known vulnerabilities for the lockfile at audit time |
| Docker and CI definitions | Parsed with the explicit database settings. Docker and hosted CI execution remain unverified |

The audit added 12 unit, integration and recovery regressions and six browser scenarios. The previous safety assertions remain. The expiry fixture now uses a distinct blood group because a quantity-only edit is covered by the stronger duplicate rule.
