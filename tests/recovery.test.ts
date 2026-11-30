
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { demoOrg, demoSignIn, digest, identity } from "../src/server/auth";
import { createRequest, manageShare } from "../src/server/coordination";
import { database, openDb } from "../src/server/db";

test("offline PGlite backup opens independently and retains request and share revocation state", async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(path.join(temp, "raktsetu-recovery-"));
  assert.equal(path.dirname(root), temp);
  assert(path.basename(root).startsWith("raktsetu-recovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const target = path.join(root, "restored");
  process.env.RAKTSETU_MODE = "sandbox";
  process.env.RAKTSETU_ORIGIN = "http://localhost:3000";
  process.env.RAKTSETU_DATA_DIR = source;
  delete process.env.DATABASE_URL;
  delete process.env.RAKTSETU_DATABASE_URL;

  const primary = await database();
  let requestId: string;
  let linkDigest: string;
  try {
    const user = (await identity(await demoSignIn("attendant")))!;
    const request = await createRequest(user, randomUUID(), {
      hospitalId: demoOrg, units: 2, bloodGroup: "B+", component: "red_cells",
      language: "en-IN", source: "demo", urgency: "unspecified",
      deadline: new Date(Date.now() + 3_600_000).toISOString(),
      confirmed: true, forwardedAuthorized: false, acknowledgeDuplicate: false,
    });
    requestId = request.id;
    const { token } = await manageShare(user, requestId, false);
    assert(token);
    linkDigest = digest(token);
    await manageShare(user, requestId, true);
  } finally {
    await primary.close();
  }

  await cp(source, target, { recursive: true });
  process.env.RAKTSETU_DATA_DIR = target;
  const restored = await openDb();
  try {
    const [result] = (await restored.query("select r.id,r.status,l.revoked_at is not null as revoked from requests r join share_links l on r.id=l.request_id where r.id=$1 and l.digest=$2", [requestId, linkDigest])).rows;
    assert.deepEqual(result, { id: requestId, status: "awaiting_clinical", revoked: true });
    const schemas = (await restored.query("select name from migrations")).rows;
    assert(schemas.some(item => (item as { name: string }).name === "008_remove_deleted_donor_profile.sql"));
  } finally {
    await restored.close();
  }
});
