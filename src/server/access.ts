import { createHash, timingSafeEqual } from "node:crypto";

const secret = /^[A-Za-z0-9_-]{43,128}$/;

export function publicWorkspaceEnabled() {
  return process.env.RAKTSETU_MODE === "showcase";
}

export function connectedWorkspaceEnabled() {
  return process.env.RAKTSETU_MODE === "connected";
}

function secureDatabaseURL(value: string) {
  const url = URL.parse(value);
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error("The managed pilot database must use a PostgreSQL connection URL.");
  }
  url.searchParams.set("sslmode", "verify-full");
  url.searchParams.delete("options");
  return url.href;
}

type WorkspaceSettings = {
  origin: URL;
  publicWorkspace: boolean;
  connected: boolean;
  gatewayToken?: string;
  pilotPassword?: string;
  databaseURL?: string;
};

export function settings(): WorkspaceSettings {
  const mode = process.env.RAKTSETU_MODE || "sandbox";
  const publicWorkspace = publicWorkspaceEnabled();
  const connected = connectedWorkspaceEnabled();
  if (mode !== "sandbox" && !publicWorkspace && !connected) throw new Error("RaktSetu clinical operation is gated.");
  const origin = new URL(process.env.RAKTSETU_ORIGIN || "http://localhost:3000");
  if (!["http:", "https:"].includes(origin.protocol) || origin.href !== origin.origin + "/") {
    throw new Error("Set RAKTSETU_ORIGIN to a bare HTTP or HTTPS origin.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (publicWorkspace) {
    if (!loopback && origin.protocol !== "https:") throw new Error("The public workspace requires HTTPS.");
    return { origin, publicWorkspace, connected, gatewayToken: undefined, pilotPassword: undefined, databaseURL: undefined };
  }
  if (connected) {
    const raw = process.env.RAKTSETU_DATABASE_URL || process.env.RAKTSETU_DATABASE_DATABASE_URL_UNPOOLED;
    if (!loopback && (origin.protocol !== "https:" || !raw)) {
      throw new Error("The hosted account workspace requires HTTPS and a PostgreSQL database.");
    }
    const databaseURL = raw && !loopback ? secureDatabaseURL(raw) : raw;
    return { origin, publicWorkspace, connected, gatewayToken: undefined, pilotPassword: undefined, databaseURL };
  }
  const gatewayToken = process.env.RAKTSETU_GATEWAY_TOKEN;
  const pilotPassword = process.env.RAKTSETU_PILOT_PASSWORD;
  const managedPilotDatabase = pilotPassword ? process.env.RAKTSETU_DATABASE_DATABASE_URL : undefined;
  const databaseURL = process.env.RAKTSETU_DATABASE_URL ||
    (managedPilotDatabase ? secureDatabaseURL(managedPilotDatabase) : undefined);
  if (pilotPassword !== undefined && (loopback || origin.protocol !== "https:" || !secret.test(pilotPassword) || !databaseURL)) {
    throw new Error("The private pilot requires HTTPS, a random access password, and a dedicated PostgreSQL database.");
  }
  if (!loopback && (origin.protocol !== "https:" || (!pilotPassword && (!gatewayToken || !secret.test(gatewayToken))))) {
    throw new Error("A remote sandbox requires HTTPS and RAKTSETU_GATEWAY_TOKEN from a private access gateway.");
  }
  if (process.env.DATABASE_URL && !databaseURL) {
    throw new Error("Set RAKTSETU_DATABASE_URL explicitly for a dedicated sandbox database.");
  }
  return { origin, publicWorkspace, connected, gatewayToken: loopback ? undefined : gatewayToken, pilotPassword, databaseURL };
}

function matches(provided: string | null, expected: string) {
  if (!provided || provided.length !== expected.length) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostMatchesOrigin(config: ReturnType<typeof settings>, host: string | null) {
  if (!host) return false;
  if (host === config.origin.host) return true;
  if (config.pilotPassword || config.gatewayToken || config.publicWorkspace) return false;
  if (process.env.RAKTSETU_TRUST_REQUEST_HOST === "1") return true;
  if (!LOOPBACK_HOSTS.has(config.origin.hostname)) return false;
  const parsed = URL.parse(`http://${host}`);
  return Boolean(parsed && LOOPBACK_HOSTS.has(parsed.hostname) && parsed.port === config.origin.port);
}

export function requestOriginAllowed(config: ReturnType<typeof settings>, headers: Headers) {
  if (headers.get("sec-fetch-site") === "cross-site") return false;
  const requestOrigin = headers.get("origin");
  if (!requestOrigin) return false;
  if (requestOrigin === config.origin.origin) return true;
  if (config.pilotPassword || config.gatewayToken || config.publicWorkspace) return false;
  const host = headers.get("host");
  if (!host || !hostMatchesOrigin(config, host)) return false;
  const parsedOrigin = URL.parse(requestOrigin);
  return Boolean(parsedOrigin && parsedOrigin.host === host && ["http:", "https:"].includes(parsedOrigin.protocol));
}

export function sandboxRequestAllowed(config: ReturnType<typeof settings>, headers: Headers) {
  if (config.publicWorkspace || !hostMatchesOrigin(config, headers.get("host"))) return false;
  if (config.connected) return true;
  if (config.pilotPassword) {
    const encoded = Buffer.from("pilot:" + config.pilotPassword, "ascii").toString("base64");
    const credential = headers.get("authorization");
    return credential?.slice(0, 6).toLowerCase() === "basic " && matches(credential.slice(6), encoded);
  }
  return !config.gatewayToken || matches(headers.get("x-raktsetu-gateway"), config.gatewayToken);
}
