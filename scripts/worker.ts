
import { setTimeout as delay } from "node:timers/promises";
import { database } from "../src/server/db";
import { runMaintenance } from "../src/server/operations";

async function run() {
  if (!process.env.RAKTSETU_DATABASE_URL) throw new Error("The standalone worker requires PostgreSQL. The embedded sandbox runs maintenance during request handling.");
  const control = new AbortController();
  process.once("SIGTERM", () => control.abort());
  process.once("SIGINT", () => control.abort());
  let backoff = 5000;
  while (!control.signal.aborted) {
    try {
      await runMaintenance();
      backoff = 5000;
    } catch {
      console.error(JSON.stringify({ event: "maintenance_failure", retryMs: backoff }));
      backoff = Math.min(backoff * 2, 60_000);
    }
    await delay(backoff, undefined, { signal: control.signal }).catch(() => undefined);
  }
  await (await database()).close();
}
run().catch(() => {
  console.error(JSON.stringify({ event: "worker_start_failure" }));
  process.exitCode = 1;
});
