
import { performance } from "node:perf_hooks";

const origin = new URL(process.env.LOAD_ORIGIN || "http://localhost:3000");
if (origin.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
  throw new Error("Run synthetic load only against a localhost sandbox.");
}
const count = 120;
const concurrency = 8;
const samples = [];
const path = "/api/extract";
const body = JSON.stringify({ text: "B positive, two units of packed red cells at Anvaya Hospital tomorrow." });
async function measure() {
  const start = performance.now();
  const response = await fetch(new URL(path, origin), {
    method: "POST", headers: { origin: origin.origin, "content-type": "application/json" }, body, signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  return { ok: response.ok && result.draft?.bloodGroup === "B+", duration: performance.now() - start };
}
for (let attempt = 0; attempt < 5; attempt++) {
  if (!(await measure()).ok) throw new Error("Warmup failed. Verify the sandbox and allow any rate-limit window to clear.");
}
const started = performance.now();
await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
  for (let index = worker; index < count; index += concurrency) samples.push(await measure());
}));
const elapsed = performance.now() - started;
const times = samples.map(item => item.duration).sort((a, b) => a - b);
const quantile = fraction => Number(times[Math.ceil(times.length * fraction) - 1].toFixed(2));
const failed = samples.filter(item => !item.ok).length;
console.log(JSON.stringify({ path, requests: count, concurrency, failed, p50Ms: quantile(.5), p95Ms: quantile(.95), maxMs: quantile(1), requestsPerSecond: Number((count / (elapsed / 1000)).toFixed(2)) }, null, 2));
if (failed) process.exitCode = 1;
