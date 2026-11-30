
import { randomUUID } from "node:crypto";
import { demoOrg, demoSignIn, identity, seedDemo, signOut } from "../src/server/auth";
import { createRequest, stepRequest } from "../src/server/coordination";
import { atomic, database, query } from "../src/server/db";

async function seedCompletedRequest() {
  await atomic(async () => {
    await query("select pg_advisory_xact_lock(623541558)");
    const existing = await query("select 1 from fulfillments where reference='SEED-DEMO-OUTCOME'");
    if (existing.length) return;
    const attendantToken = await demoSignIn("attendant");
    const hospitalToken = await demoSignIn("hospital");
    const attendant = await identity(attendantToken);
    const hospital = await identity(hospitalToken);
    if (!attendant || !hospital) throw new Error("The seeded demo roles are unavailable.");
    const { id } = await createRequest(attendant, randomUUID(), {
      hospitalId: demoOrg, bloodGroup: "AB-", component: "plasma", units: 1,
      deadline: new Date(Date.now() + 86_400_000).toISOString(), urgency: "scheduled",
      language: "en-IN", source: "demo", confirmed: true,
      forwardedAuthorized: false, acknowledgeDuplicate: true,
    });
    await stepRequest(hospital, id, randomUUID(), { action: "verify", version: 1, reference: "SEED-DEMO-REQUISITION", reviewed: true });
    await stepRequest(hospital, id, randomUUID(), { action: "fulfill", version: 2, reference: "SEED-DEMO-OUTCOME", units: 1, confirmed: true });
    await signOut(attendantToken);
    await signOut(hospitalToken);
  });
}

async function seed() {
  const db = await database();
  try {
    await seedDemo();
    await seedCompletedRequest();
    console.log("Synthetic sandbox seed ready.");
  } finally {
    await db.close();
  }
}
seed().catch(() => {
  console.error("Sandbox seed failed. Check the database configuration and stop any embedded app instance before seeding.");
  process.exitCode = 1;
});
