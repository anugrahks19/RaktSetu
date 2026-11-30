
import { defineConfig } from "@playwright/test";
import { createHash } from "node:crypto";

const origin = "http://localhost:3100";
const mode = process.env.RAKTSETU_MODE === "showcase" ? "showcase" : process.env.RAKTSETU_MODE === "connected" ? "connected" : "sandbox";
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: mode === "showcase" ? "showcase.spec.ts" : mode === "connected" ? "connected.spec.ts" : ["audit.spec.ts", "journeys.spec.ts"],
  workers: 1,
  timeout: 50_000,
  use: {
    baseURL: origin,
    actionTimeout: 10_000,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname localhost --port 3100",
    env: {
      RAKTSETU_ORIGIN: origin, RAKTSETU_DATA_DIR: "memory://", RAKTSETU_MODE: mode,
      DATABASE_URL: "", RAKTSETU_DATABASE_URL: "", RAKTSETU_DATABASE_DATABASE_URL: "", SARVAM_API_KEY: "",
      RAKTSETU_BOOTSTRAP_ADMIN_EMAIL: "test-admin@example.invalid",
      RAKTSETU_BOOTSTRAP_ADMIN_CODE_HASH: createHash("sha256").update("t".repeat(43)).digest("hex"),
    },
    url: origin + "/api/ready",
    timeout: 60_000,
  },
});
