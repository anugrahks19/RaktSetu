
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Identity, Submission } from "../src/lib/domain";
import { demoOrg, demoSignIn, identity, register, signIn, throttle } from "../src/server/auth";
import { createInstitution } from "../src/server/accounts";
import { createRequest, expireRequests, getRequest, getRequests, getStock, manageShare, publicRequest, saveStock, stepRequest } from "../src/server/coordination";
import { database, query } from "../src/server/db";
import { donorInvitations, exportMetrics, metrics, platformOrganizations, respond, saveDonor, updateOrg, updateStaff, type DonorProfile } from "../src/server/operations";

const otherOrg = "10000000-0000-4000-8000-000000000002";
let owner: Identity, hospital: Identity, bank: Identity, donor: Identity, admin: Identity;
let ownerToken: string;
const fixture = (extra: Partial<Submission> = {}): Submission => ({
  hospitalId: demoOrg, deadline: new Date(Date.now() + 86_400_000).toISOString(), bloodGroup: "B+",
  units: 2, component: "red_cells", language: "ml-IN", source: "demo", urgency: "urgent",
  confirmed: true, forwardedAuthorized: false, acknowledgeDuplicate: true, ...extra,
});

before(async () => {
  process.env.RAKTSETU_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  if (process.env.TEST_DATABASE_URL) process.env.RAKTSETU_DATABASE_URL = process.env.TEST_DATABASE_URL;
  else delete process.env.RAKTSETU_DATABASE_URL;
  ownerToken = await demoSignIn("attendant");
  owner = (await identity(ownerToken))!;
  hospital = (await identity(await demoSignIn("hospital")))!;
  bank = (await identity(await demoSignIn("blood_bank")))!;
  donor = (await identity(await demoSignIn("donor")))!;
  admin = (await identity(await demoSignIn("org_admin")))!;
});
after(async () => (await database()).close());

test("identity, optional consent, and throttling persist in the database", async () => {
  const email = "sample@example.invalid";
  const password = "synthetic-passphrase";
  const created = await register({ email, password, role: "attendant", name: "Sample Account" });
  assert.equal((await identity(created))?.contactVerified, false);
  const signed = await signIn(email, password);
  assert.equal((await identity(signed))?.email, email);
  await assert.rejects(() => signIn(email, "wrong-but-long"), { code: "CREDENTIALS" });
  await query("update sessions set expires_at=now() where user_id=$1", [(await identity(created))?.id]);
  assert.equal(await identity(created), null);
  assert.equal(await identity("x"), null);
  const name = randomUUID();
  await throttle(name, 1, 60);
  await assert.rejects(() => throttle(name, 1, 60), { code: "RATE_LIMIT" });
});

test("request lifecycle persists owner confirmation, scope, outcomes and share revocation", async () => {
  const key = randomUUID();
  const req = fixture();
  const [first, second] = await Promise.all([createRequest(owner, key, req), createRequest(owner, key, req)]);
  assert.equal(first.id, second.id);
  const id = first.id;
  await assert.rejects(() => createRequest(owner, key, { ...req, units: 3 }), { code: "IDEMPOTENCY_MISMATCH" });
  await assert.rejects(() => createRequest(owner, randomUUID(), { ...req, acknowledgeDuplicate: false }), { code: "POSSIBLE_DUPLICATE" });
  await assert.rejects(() => createRequest(owner, randomUUID(), { ...req, source: "forwarded" }), { code: "FORWARD_AUTHORIZATION" });

  const out = await createRequest(owner, randomUUID(), fixture({ hospitalId: otherOrg }));
  await assert.rejects(() => getRequest(hospital, out.id), { code: "NOT_FOUND" });
  await assert.rejects(() => stepRequest(hospital, out.id, randomUUID(), { action: "verify", version: 1, reference: "REQ-01", reviewed: true }), { code: "NOT_FOUND" });
  await assert.rejects(() => stepRequest(owner, id, randomUUID(), { action: "verify", version: 1, reference: "REQ-01", reviewed: true }), { code: "ACTION_FORBIDDEN" });

  const { token } = await manageShare(owner, id, false);
  assert(token);
  const before = await publicRequest(token);
  assert.equal(before.bloodGroup, null);
  assert(!Object.hasOwn(before, "ownerId"));
  assert(!Object.hasOwn(before, "requisition"));
  await assert.rejects(() => publicRequest("x".repeat(43)), { code: "SHARE_UNKNOWN" });

  await stepRequest(hospital, id, randomUUID(), { action: "verify", version: 1, reference: "REQ-01", reviewed: true });
  await stepRequest(hospital, id, randomUUID(), { action: "check", version: 2 });
  await stepRequest(bank, id, randomUUID(), { action: "invite", version: 3 });
  const invitations = await donorInvitations(donor);
  assert.equal(invitations.length, 1);
  assert.equal(invitations[0].delivery, "simulated");
  await respond(donor, invitations[0].id, "accepted");
  assert.equal((await getRequest(owner, id)).request.fulfilledUnits, 0);
  await respond(donor, invitations[0].id, "withdrawn");
  assert.equal((await getRequest(owner, id)).request.fulfilledUnits, 0);

  const results = await Promise.allSettled([
    stepRequest(hospital, id, randomUUID(), { action: "fulfill", version: 4, reference: "OUT-01", units: 1, confirmed: true }),
    stepRequest(bank, id, randomUUID(), { action: "fulfill", version: 4, reference: "OUT-02", units: 1, confirmed: true }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected" && result.reason.code === "STALE_VERSION").length, 1);
  assert.equal((await publicRequest(token)).remaining, 1);
  await assert.rejects(() => stepRequest(bank, id, randomUUID(), { action: "fulfill", version: 5, reference: "OUT-03", units: 2, confirmed: true }), { code: "UNITS_REMAINING" });
  await stepRequest(bank, id, randomUUID(), { action: "fulfill", version: 5, reference: "OUT-03", units: 1, confirmed: true });
  const completed = await publicRequest(token);
  assert.equal(completed.remaining, 0);
  assert.equal(completed.status, "fulfilled");
  assert.equal((await metrics(hospital)).donorResponses, 1);
  assert.match(await exportMetrics(admin), /fulfilled,1/);
  await manageShare(owner, id, true);
  await assert.rejects(() => publicRequest(token), { code: "SHARE_UNKNOWN" });
});

test("expiry and opt-out close recruitment without forging fulfillment", async () => {
  const profile: DonorProfile = { bloodGroup: "B+", components: ["red_cells"], radius: 1, city: "Kochi", consent: true, available: true };
  await saveDonor(donor, profile);
  const local = await createRequest(owner, randomUUID(), fixture({ units: 3, source: "typed" }));
  await stepRequest(hospital, local.id, randomUUID(), { action: "verify", version: 1, reference: "REQ-03", reviewed: true });
  await stepRequest(bank, local.id, randomUUID(), { action: "invite", version: 2 });
  assert.equal((await getRequest(bank, local.id)).responses.length, 0);
  await saveDonor(donor, { ...profile, radius: 20 });
  await stepRequest(bank, local.id, randomUUID(), { action: "invite", version: 3 });
  assert.equal((await getRequest(bank, local.id)).responses[0].state, "invited");
  await saveDonor(donor, { ...profile, radius: 20, consent: false });
  assert.equal((await getRequest(bank, local.id)).responses[0].state, "withdrawn");

  const expiring = await createRequest(owner, randomUUID(), fixture({ bloodGroup: "O-" }));
  await query("update requests set deadline=now()-interval '1 minute' where id=$1", [expiring.id]);
  assert.equal(await expireRequests(expiring.id), 1);
  assert.equal((await getRequest(owner, expiring.id)).request.status, "expired");
  const cancelled = await createRequest(owner, randomUUID(), fixture({ units: 4 }));
  await stepRequest(owner, cancelled.id, randomUUID(), { action: "cancel", version: 1 });
  assert.equal((await getRequest(owner, cancelled.id)).request.status, "cancelled");
});

test("organization entitlements and changing roles revoke existing sessions", async () => {
  await updateOrg(admin, { plan: "starter", sponsorship: "Sandbox CSR", outreach: false, expiresAt: null });
  await assert.rejects(() => exportMetrics(admin), { code: "PLAN_ENTITLEMENT" });
  const staffToken = await demoSignIn("volunteer");
  const staff = await identity(staffToken);
  assert(staff);
  await updateStaff(admin, { id: staff.id, role: "hospital", active: false });
  assert.equal(await identity(staffToken), null);
  assert.equal((await identity(ownerToken))?.role, "attendant");
});

test("critical edits require current confirmation before clinical verification", async () => {
  const original = fixture({ bloodGroup: "AB-", units: 6 });
  const { id } = await createRequest(owner, randomUUID(), original);
  await stepRequest(owner, id, randomUUID(), { action: "edit", version: 1, request: { ...original, units: 5 } });
  const updated = await getRequest(owner, id);
  assert.equal(updated.request.status, "awaiting_clinical");
  assert.equal(updated.request.units, 5);
  assert.equal(updated.request.version, 2);
  assert(updated.events.some(event => event.action === "edit"));
  await stepRequest(hospital, id, randomUUID(), { action: "verify", reference: "REQ-EDITED", reviewed: true, version: 2 });
  await assert.rejects(() => stepRequest(owner, id, randomUUID(), { action: "edit", version: 3, request: original }), { code: "INVALID_STATE" });
  await assert.rejects(() => query("update requests set units=6 where id=$1", [id]), { code: "23514" });
  await assert.rejects(() => query("update requests set status='partial',fulfilled_units=1 where id=$1", [id]), { code: "23514" });
});

test("live training credentials authenticate admin, hospital, and donor accounts and reject wrong passwords", async () => {
  await assert.rejects(() => signIn("admin.raktsetu@gmail.com", "WrongPassword12!"), { code: "CREDENTIALS" });
  const adminToken = await signIn("admin.raktsetu@gmail.com", "RaktSetu#Adm94!");
  const adminUser = (await identity(adminToken))!;
  assert.equal(adminUser.role, "platform_admin");
  const orgs = await platformOrganizations(adminUser);
  assert(orgs.length >= 8);

  const staffToken = await signIn("hosndbc.raktsetu@gmail.com", "RaktSetu#Hsp72!");
  const staffUser = (await identity(staffToken))!;
  assert.equal(staffUser.role, "hospital");
  assert(staffUser.orgId);
  assert((await getRequests(staffUser)).length >= 8);
  assert((await getStock(staffUser)).length >= 7);

  const donorToken = await signIn("donor.raktsetu@gmail.com", "RaktSetu#Dnr58!");
  const donorUser = (await identity(donorToken))!;
  assert.equal(donorUser.role, "donor");
  assert((await donorInvitations(donorUser)).length >= 4);

  // Separate requester accounts must not see the seeded showcase requests.
  const freshRequester = (await identity(await register({ email: "fresh-req@example.invalid", password: "synthetic-passphrase", role: "attendant", name: "Fresh Requester" })))!;
  assert.equal((await getRequests(freshRequester)).length, 0);

  // Blood bank seeded account authenticates and can save stock & coordinate donors.
  const bankToken = await signIn("bloodbank.raktsetu@gmail.com", "RaktSetu#Bbk64!");
  const bankUser = (await identity(bankToken))!;
  assert.equal(bankUser.role, "blood_bank");
  await saveStock(bankUser, { bloodGroup: "O-", component: "platelets", units: 2 });

  // Flexible donor cities & ABO/Rh clinical compatibility (O- universal red cell donor matches B+ recipient).
  process.env.RAKTSETU_MODE = "connected";
  const madrasHospital = await createInstitution(adminUser, {
    name: "Madras Care Centre", city: "Chennai", latitude: 13.08, longitude: 80.27, aliases: ["madras care"],
  });
  const bankUserId = randomUUID();
  await query("insert into users(id,email,name,password,role,org_id) values($1,$2,'Chennai Bank','','blood_bank',$3)",
    [bankUserId, "chennai-bank@example.invalid", madrasHospital.id]);
  const chennaiBank = (await identity(await (await import("../src/server/auth")).sessionFor(bankUserId)))!;
  const verifierId = randomUUID();
  await query("insert into users(id,email,name,password,role,org_id) values($1,$2,'Chennai Hospital','','hospital',$3)",
    [verifierId, "chennai-hosp@example.invalid", madrasHospital.id]);
  const chennaiHospital = (await identity(await (await import("../src/server/auth")).sessionFor(verifierId)))!;
  const compatDonor = (await identity(await register({ email: "compat-donor@example.invalid", password: "synthetic-passphrase", role: "donor", name: "O- Donor" })))!;
  await saveDonor(compatDonor, { bloodGroup: "O-", components: ["red_cells"], city: "Chennai", radius: 20, consent: true, available: true });
  const compatReq = await createRequest(owner, randomUUID(), fixture({ hospitalId: madrasHospital.id, bloodGroup: "B+", component: "red_cells" }));
  await stepRequest(chennaiHospital, compatReq.id, randomUUID(), { action: "verify", version: 1, reference: "CHN-REQ-01", reviewed: true });
  const invitedResult = await stepRequest(chennaiBank, compatReq.id, randomUUID(), { action: "invite", version: 2 });
  assert.equal(invitedResult.invited, 1);
  process.env.RAKTSETU_MODE = "sandbox";
});
