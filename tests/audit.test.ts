
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import type { Identity, Submission } from "../src/lib/domain";
import { blankDraft } from "../src/lib/domain";
import { raktGuard } from "../src/lib/raktguard";
import { proxy } from "../src/proxy";
import { demoOrg, demoSignIn, eraseAccount, identity, register, signOut } from "../src/server/auth";
import { createRequest, getRequest, getRequests, getStock, manageShare, publicRequest, stepRequest } from "../src/server/coordination";
import { sandboxRequestAllowed, settings } from "../src/server/access";
import { database, query } from "../src/server/db";
import { donorInvitations, metrics, respond, runMaintenance, saveDonor, updateOrg } from "../src/server/operations";
import { transcribe } from "../src/server/voice";

const org2 = "10000000-0000-4000-8000-000000000002";
let attendant: Identity, hospital: Identity, bank: Identity, admin: Identity;
let other: Identity;

const request = (fields: Partial<Submission> = {}): Submission => ({
  hospitalId: demoOrg, deadline: new Date(Date.now() + 12 * 3_600_000).toISOString(),
  bloodGroup: "B+", component: "red_cells", units: 2, language: "en-IN", source: "typed", urgency: "urgent",
  confirmed: true, acknowledgeDuplicate: true, forwardedAuthorized: false, ...fields,
});
const account = (role: "attendant" | "donor", email = randomUUID() + "@example.invalid") =>
  register({ name: "Synthetic Audit Account", role, email, password: "audit-only-passphrase" });

const verify = (id: string, n: number) => stepRequest(hospital, id, randomUUID(), { action: "verify", version: 1, reviewed: true, reference: "AUDIT-REQ-" + n });

before(async () => {
  process.env.RAKTSETU_MODE = "sandbox";
  process.env.RAKTSETU_ORIGIN = "http://localhost:3000";
  process.env.RAKTSETU_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  if (process.env.TEST_AUDIT_DATABASE_URL) process.env.RAKTSETU_DATABASE_URL = process.env.TEST_AUDIT_DATABASE_URL;
  else delete process.env.RAKTSETU_DATABASE_URL;
  [attendant, hospital, bank, admin] = await Promise.all(
    (["attendant", "hospital", "blood_bank", "org_admin"] as const).map(async role => (await identity(await demoSignIn(role)))!),
  );
  other = (await identity(await account("attendant")))!;
});
after(async () => (await database()).close());

test("non-loopback requires a private gateway and inherited database settings fail closed", t => {
  const previous = { ...process.env };
  t.after(() => {
    for (const key of ["RAKTSETU_MODE", "RAKTSETU_ORIGIN", "RAKTSETU_GATEWAY_TOKEN", "RAKTSETU_PILOT_PASSWORD", "DATABASE_URL", "RAKTSETU_DATABASE_URL", "RAKTSETU_DATABASE_DATABASE_URL"]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.RAKTSETU_ORIGIN = "https://sandbox.example.invalid";
  delete process.env.RAKTSETU_GATEWAY_TOKEN;
  assert.throws(settings, /private access gateway/);
  const key = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  process.env.RAKTSETU_GATEWAY_TOKEN = key;
  const config = settings();
  assert.equal(sandboxRequestAllowed(config, new Headers({ host: config.origin.host })), false);
  assert.equal(sandboxRequestAllowed(config, new Headers({ host: "another.example.invalid", "x-raktsetu-gateway": key })), false);
  assert.equal(sandboxRequestAllowed(config, new Headers({ host: config.origin.host, "x-raktsetu-gateway": key })), true);
  delete process.env.RAKTSETU_DATABASE_URL;
  process.env.RAKTSETU_DATABASE_DATABASE_URL = "postgresql://pilot@example.invalid/pilot?sslmode=require";
  process.env.DATABASE_URL = "inherited-setting";
  assert.throws(settings, /dedicated sandbox database/);

  process.env.RAKTSETU_PILOT_PASSWORD = key;
  assert.equal(settings().databaseURL, "postgresql://pilot@example.invalid/pilot?sslmode=verify-full");
  delete process.env.RAKTSETU_DATABASE_DATABASE_URL;
  assert.throws(settings, /dedicated PostgreSQL database/);
  process.env.RAKTSETU_DATABASE_URL = "postgresql://pilot@example.invalid/pilot";
  const pilot = settings();
  assert.equal(pilot.publicWorkspace, false);
  const authorization = "Basic " + Buffer.from("pilot:" + key).toString("base64");
  assert.equal(sandboxRequestAllowed(pilot, new Headers({ host: pilot.origin.host, "x-raktsetu-gateway": key })), false);
  assert.equal(sandboxRequestAllowed(pilot, new Headers({ host: pilot.origin.host, authorization })), true);
  assert.equal(sandboxRequestAllowed(pilot, new Headers({ host: "wrong.example.invalid", authorization })), false);
  assert.equal(sandboxRequestAllowed({ ...pilot, pilotPassword: key + "X" }, new Headers({ host: pilot.origin.host, authorization })), false);

  const page = (headers: Record<string, string>) => proxy(new NextRequest(pilot.origin, { headers }));
  const denied = page({ host: pilot.origin.host });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("www-authenticate"), 'Basic realm="RaktSetu private pilot"');
  assert.equal(page({ host: "wrong.example.invalid", authorization }).status, 404);
  const allowed = page({ host: pilot.origin.host, authorization });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("cache-control"), "private, no-store");

  process.env.RAKTSETU_MODE = "showcase";
  const showcase = settings();
  assert.equal(showcase.publicWorkspace, true);
  assert.equal(showcase.databaseURL, undefined);
  assert.equal(sandboxRequestAllowed(showcase, new Headers({ host: showcase.origin.host, authorization })), false);
  assert.equal(page({ host: showcase.origin.host }).status, 200);
});

test("reserved demo identities cannot be registered or deleted and revoked sessions cannot write", async () => {
  await assert.rejects(() => account("attendant", "hospital@raktsetu-demo.invalid"), { code: "DEMO_EMAIL_RESERVED" });
  await assert.rejects(() => eraseAccount(attendant), { code: "ACCOUNT_DELETE_FORBIDDEN" });
  const token = await account("attendant");
  const snapshot = (await identity(token))!;
  await signOut(token);
  await assert.rejects(() => createRequest(snapshot, randomUUID(), request()), { code: "SIGN_IN" });
});

test("ambiguous, negated and revised speech leaves clinical fields unresolved", () => {
  const testHospital = { id: demoOrg, name: "Anvaya Hospital", city: "Kochi", contact: null, aliases: ["anvaya"] };
  for (const text of ["twenty one units", "1 or 2 units", "2 to 3 units", "not two units", "half a unit", "at least two units", "ek ya do unit"]) {
    assert.equal(raktGuard(text, []).draft.units, null, text);
  }
  for (const text of ["No plasma needed", "प्लाज़्मा नहीं चाहिए", "പ്ലാസ്മ വേണ്ട"]) {
    assert.equal(raktGuard(text, []).draft.component, null, text);
  }
  assert.equal(raktGuard("Not B positive", []).draft.bloodGroup, null);
  assert.equal(raktGuard("B plus or minus", []).draft.bloodGroup, null);
  assert.equal(raktGuard("B postive", [], { ...blankDraft, bloodGroup: "A+" }).draft.bloodGroup, null);
  assert.equal(raktGuard("Anvayapuram", [testHospital]).draft.hospitalId, null);
  assert.equal(raktGuard("Anvaya Hospitalil", [testHospital]).draft.hospitalId, demoOrg);
  assert.equal(raktGuard("change to tomorrow", [], { ...blankDraft, deadline: request().deadline }).draft.deadline, null);
  assert.equal(raktGuard("B positive, packed red cells and two units", []).draft.units, 2);
});

test("duplicates warn the owner about their own requests without exposing another family's activity", async () => {
  const input = request({ bloodGroup: "A+", units: 2, acknowledgeDuplicate: false });
  await createRequest(attendant, randomUUID(), input);
  await assert.rejects(() => createRequest(attendant, randomUUID(), { ...input, units: 3 }), { code: "POSSIBLE_DUPLICATE" });
  const similar = await createRequest(other, randomUUID(), { ...input, units: 3 });
  assert.equal((await getRequest(other, similar.id)).possibleDuplicates, 0);
  const scoped = await getRequest(hospital, similar.id);
  assert.equal(scoped.possibleDuplicates, 1);
  assert(!Object.hasOwn(scoped.request, "ownerId"));
  const remote = await createRequest(other, randomUUID(), { ...input, hospitalId: org2 });
  await assert.rejects(() => getRequest(hospital, remote.id), { code: "NOT_FOUND" });
});

test("one institutional receipt can update only one request and totals commit with the ledger", async () => {
  const { id: a } = await createRequest(attendant, randomUUID(), request({ bloodGroup: "A-", units: 3 }));
  const { id: b } = await createRequest(other, randomUUID(), request({ bloodGroup: "A-", units: 3 }));
  await verify(a, 1);
  await verify(b, 2);
  const receipt = "AUDIT OUTCOME ONCE";
  const results = await Promise.allSettled([
    stepRequest(hospital, a, randomUUID(), { action: "fulfill", version: 2, reference: receipt, units: 1, confirmed: true }),
    stepRequest(bank, b, randomUUID(), { action: "fulfill", version: 2, reference: "audit  outcome  once", units: 1, confirmed: true }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const denied = results.find(result => result.status === "rejected");
  assert.equal(denied?.reason.code, "FULFILLMENT_REPLAY");
  const [totals] = await query<{ units: number }>("select sum(fulfilled_units)::int as units from requests where id in ($1,$2)", [a, b]);
  assert.equal(totals.units, 1);
  await assert.rejects(() => query("insert into fulfillments(request_id,actor_id,units,reference) values($1,$2,1,'AUDIT-NO-AGGREGATE')", [a, hospital.id]), { code: "23514" });
  await assert.rejects(() => query("insert into fulfillments(request_id,actor_id,units,reference) values($1,$2,1,'AUDIT-WRONG-ROLE')", [a, attendant.id]), { code: "23514" });
  await assert.rejects(() => query("update fulfillments set units=2 where reference=$1", [receipt]), { code: "23514" });
  await assert.rejects(() => query("update requests set deadline=deadline+interval '1 hour' where id=$1", [a]), { code: "23514" });
});

test("editing a forwarded requisition preserves the original attestation", async () => {
  const forwarded = request({ bloodGroup: "AB+", source: "forwarded", forwardedAuthorized: true });
  const { id } = await createRequest(attendant, randomUUID(), forwarded);
  await assert.rejects(() => stepRequest(attendant, id, randomUUID(), {
    action: "edit", version: 1, request: { ...forwarded, source: "typed", units: 1, forwardedAuthorized: false },
  }), { code: "REQUEST_PROVENANCE" });
  await assert.rejects(() => stepRequest(attendant, id, randomUUID(), {
    action: "edit", version: 1, request: { ...forwarded, units: 1, forwardedAuthorized: false },
  }), { code: "FORWARD_AUTHORIZATION" });
  assert.equal((await getRequest(attendant, id)).request.units, 2);
});

test("cancelled public requests hide medical details and stale stock hides the quantity", async () => {
  const { id } = await createRequest(attendant, randomUUID(), request({ bloodGroup: "O+", units: 3 }));
  await verify(id, 3);
  const { token } = await manageShare(attendant, id, false);
  assert(token);
  assert.equal((await publicRequest(token)).remaining, 3);
  await stepRequest(attendant, id, randomUUID(), { action: "cancel", version: 2 });
  const closed = await publicRequest(token);
  assert.deepEqual([closed.status, closed.bloodGroup, closed.component, closed.units, closed.remaining], ["cancelled", null, null, null, null]);

  await query("update stock set observed_at=now()-interval '7 hours' where org_id=$1", [demoOrg]);
  const rows = await getStock(hospital);
  assert(rows.length);
  assert(rows.every(row => row.stale && row.units === null));
});

test("reads report elapsed requests even when expiry maintenance cannot clear the whole backlog", async () => {
  await query("insert into requests(owner_id,org_id,blood_group,component,units,deadline,language,source,urgency) select $1,$2,'O-','whole_blood',1,now()-interval '1 second','en-IN','typed','urgent' from generate_series(1,350)", [attendant.id, org2]);
  const [before] = await query<{ count: number }>("select count(*)::int as count from requests where org_id=$1 and status='awaiting_clinical' and deadline<=now()", [org2]);
  assert.equal(before.count, 350);
  const rows = await getRequests(attendant);
  assert.equal(rows.length, 20);
  assert(rows.every(row => row.status === "expired"));
  const [after] = await query<{ count: number }>("select count(*)::int as count from requests where org_id=$1 and status='awaiting_clinical' and deadline<=now()", [org2]);
  assert.equal(after.count, 250);
});

test("outreach stops on preference mismatch or organization opt-out and erasure drops the donor profile", async () => {
  const token = await account("donor");
  const donor = (await identity(token))!;
  const prefs = { bloodGroup: "AB-" as const, components: ["red_cells" as const], city: "Kochi" as const, radius: 20, consent: true, available: true };
  await saveDonor(donor, prefs);

  const first = await createRequest(attendant, randomUUID(), request({ bloodGroup: "AB-" }));
  await verify(first.id, 4);
  assert.equal((await stepRequest(bank, first.id, randomUUID(), { action: "invite", version: 2 })).invited, 1);
  const [invitation] = await donorInvitations(donor);
  await assert.rejects(() => respond(donor, invitation.id, "scheduled"), { code: "RESPONSE_ROLE" });
  await saveDonor(donor, { ...prefs, bloodGroup: "AB+" });
  assert.equal((await donorInvitations(donor))[0].state, "withdrawn");
  await assert.rejects(() => respond(donor, invitation.id, "accepted"), { code: "RESPONSE_STATE" });

  await saveDonor(donor, prefs);
  const second = await createRequest(attendant, randomUUID(), request({ bloodGroup: "AB-", units: 3 }));
  await verify(second.id, 5);
  assert.equal((await stepRequest(bank, second.id, randomUUID(), { action: "invite", version: 2 })).invited, 1);
  await updateOrg(admin, { plan: "starter", sponsorship: "", outreach: false, expiresAt: null });
  assert.equal(await runMaintenance(), 0);
  const closed = (await donorInvitations(donor)).find(row => row.state === "closed")!;
  assert(closed);
  assert.equal(closed.delivery, "closed");
  await assert.rejects(() => respond(donor, closed.id, "accepted"), { code: "RESPONSE_STATE" });
  const result = await stepRequest(bank, second.id, randomUUID(), { action: "invite", version: 3 });
  assert.equal(result.invited, 0);
  assert.equal((await metrics(hospital)).donorResponses, 0);
  await eraseAccount(donor);
  assert.equal(await identity(token), null);
  assert.equal((await query("select 1 from donors where user_id=$1", [donor.id])).length, 0);
});

function fixtureWav(metadata: boolean) {
  const bytes = Buffer.alloc(metadata ? 58 : 46);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8_000, 24);
  bytes.writeUInt32LE(16_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  if (metadata) {
    bytes.write("LIST", 36);
    bytes.writeUInt32LE(4, 40);
    bytes.write("note", 44);
  }
  const offset = metadata ? 48 : 36;
  bytes.write("data", offset);
  bytes.writeUInt32LE(2, offset + 4);
  return bytes;
}

test("upload strips ancillary metadata and checks cancellation before vendor processing", async () => {
  const original = fixtureWav(true);
  const mock = { async transcribe(bytes: ArrayBuffer) {
    assert.deepEqual(Buffer.from(bytes), fixtureWav(false));
    return "Synthetic words";
  } };
  assert.equal(await transcribe(Uint8Array.from(original).buffer, "en-IN", mock), "Synthetic words");
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => transcribe(Uint8Array.from(original).buffer, "en-IN", mock, controller.signal), { name: "AbortError" });
  const trailing = Buffer.concat([fixtureWav(false), Buffer.from([0])]);
  trailing.writeUInt32LE(trailing.length - 8, 4);
  await assert.rejects(() => transcribe(Uint8Array.from(trailing).buffer, "en-IN", mock), { code: "AUDIO_FORMAT" });
});

test("speech adapter handles missing credentials, vendor errors, and unusable transcripts", async t => {
  const bytes = Uint8Array.from(fixtureWav(false)).buffer;
  const previous = process.env.SARVAM_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = previous;
  });
  delete process.env.SARVAM_API_KEY;
  await assert.rejects(() => transcribe(bytes, "ml-IN"), { code: "VOICE_UNAVAILABLE" });
  process.env.SARVAM_API_KEY = "synthetic-test-credential";
  const fake = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(() => transcribe(bytes, "ml-IN"), { code: "VOICE_UNAVAILABLE" });
  fake.mock.mockImplementation(async () => Response.json({ transcript: " " }));
  await assert.rejects(() => transcribe(bytes, "ml-IN"), { code: "VOICE_EMPTY" });
});
