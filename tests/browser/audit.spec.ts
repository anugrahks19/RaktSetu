
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const origin = "http://localhost:3100";
const hospitalId = "10000000-0000-4000-8000-000000000001";
const otherHospitalId = "10000000-0000-4000-8000-000000000002";
const roleNames = {
  attendant: "Patient attendant", donor: "Blood donor", hospital: "Hospital coordinator",
  blood_bank: "Blood bank coordinator", org_admin: "Organization administrator", platform_admin: "Platform administrator",
};
type Role = keyof typeof roleNames;

const fixture = (extra: object = {}) => ({
  bloodGroup: "AB-", component: "platelets", units: 6, hospitalId, language: "en-IN",
  deadline: new Date(Date.now() + 12 * 3_600_000).toISOString(), source: "typed", urgency: "urgent",
  confirmed: true, acknowledgeDuplicate: true, ...extra,
});

async function post(request: APIRequestContext, path: string, payload: unknown) {
  return request.post("/api/" + path, { data: payload, headers: { origin, "idempotency-key": randomUUID() } });
}
async function switchRole(page: Page, role: Role) {
  await page.goto("/demo");
  await page.getByRole("button", { name: new RegExp("^" + roleNames[role]) }).click();
  await expect(page).not.toHaveURL(/\/demo$/);
}
async function asRole(request: APIRequestContext, role: Role) {
  expect((await post(request, "auth/demo", { role })).status()).toBe(200);
}

test("every user-facing route renders at 320px with the appropriate role", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 850 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const wcag = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
  async function open(path: string, heading: string | RegExp, ready?: string | RegExp) {
    expect((await page.goto(path))?.ok(), path).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    if (ready) await expect(page.getByText(ready, { exact: typeof ready === "string" })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBe(320);
    const violations = (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations;
    expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })), path).toEqual([]);
  }
  await open("/", /Need blood/);
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  await open("/request/new", "Type or paste the hospital request");
  await open("/request/new?mode=upload", "Review a forwarded request", "Voice-note transcription is unavailable. Paste the appeal below or enter the details manually.");
  await expect(page.getByRole("button", { name: "Transcribe voice note" })).toBeDisabled();
  await open("/help", "Contact your treating hospital");
  await expect(page.getByRole("link", { name: /Call 112/ })).toHaveAttribute("href", "tel:112");
  await expect(page.getByRole("link", { name: /Find a blood centre/ })).toHaveAttribute("href", /^https:\/\/www\.eraktkosh\.mohfw\.gov\.in\//);
  await open("/signin", "Sign in to RaktSetu");
  await open("/demo", "Choose a demo role");
  await open("/share", "Blood request status", /This link is invalid, expired or revoked\./);

  await switchRole(page, "attendant");
  await open("/requests", "Track your requests", "Create a request");
  await open("/profile", "Your account and privacy", "Contact status: unverified");
  await open("/volunteer", "Volunteer with RaktSetu");
  await expect(page.getByRole("button", { name: "Save volunteer interest" })).toBeVisible();
  const made = await post(page.request, "requests", fixture({ bloodGroup: "O-", component: "plasma" }));
  expect(made.status()).toBe(201);
  await open("/requests/" + (await made.json()).id, "Blood request", "Awaiting clinical verification");

  await switchRole(page, "donor");
  await open("/donor", "Your donor workspace", "Donation preferences");
  await open("/notifications", "Donor invitations", "Manage outreach preferences");

  await switchRole(page, "hospital");
  await open("/institution", "Coordination dashboard", "Awaiting verification");
  await switchRole(page, "blood_bank");
  await open("/stock", "Blood centre stock", "Record stock observation");
  await page.getByRole("button", { name: "Refresh observations" }).click();
  await expect(page.getByText("Unconfirmed observation")).toBeVisible();

  await switchRole(page, "org_admin");
  await open("/organization", "Organization settings", "Staff permissions");
  await switchRole(page, "platform_admin");
  await open("/platform", "Institution access", "Sandbox institutions");
  await page.getByRole("button", { name: "Run sandbox maintenance" }).click();
  await expect(page.getByText("Expiry and simulated notification maintenance completed.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("authentication controls accept literal text, revoke sessions and erase a synthetic account", async ({ page }) => {
  const email = "audit-" + randomUUID() + "@example.invalid";
  const name = "<strong>Synthetic account</strong>";
  const password = "audit-credential-only";
  await page.goto("/signin");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByRole("textbox", { name: "Display name" }).fill(name);
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Sign in to open this workspace.")).toBeVisible();
  expect((await (await page.request.get("/api/me")).json()).user).toBeNull();
  await page.getByRole("main").getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password").fill("incorrect-passphrase");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The email or password is incorrect.");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByLabel("Type DELETE to anonymize your account").fill("DELETE");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByText("Sign in to open this workspace.")).toBeVisible();
  expect((await post(page.request, "auth/login", { email, password })).status()).toBe(401);
});

test("shared status stays valid after keyboard skip and stops advertising cancelled units", async ({ context, page }) => {
  await asRole(page.request, "attendant");
  const result = await post(page.request, "requests", fixture({ bloodGroup: "B-", component: "plasma" }));
  expect(result.status()).toBe(201);
  const { id } = await result.json();
  const shared = await post(page.request, "requests/" + id + "/share", { revoke: false });
  const { token } = await shared.json();
  await asRole(page.request, "hospital");
  expect((await post(page.request, "requests/" + id, { action: "verify", version: 1, reference: "AUDIT-SHARE-VERIFY", reviewed: true })).ok()).toBe(true);

  const visitor = await context.newPage();
  await visitor.goto("/share#" + token);
  await expect(visitor.getByText("6 of 6 units outstanding")).toBeVisible();
  await visitor.keyboard.press("Tab");
  await expect(visitor.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await visitor.keyboard.press("Enter");
  await expect(visitor.getByRole("main")).toBeFocused();
  expect(new URL(visitor.url()).hash === "#" + token).toBe(true);
  await expect(visitor.getByText("6 of 6 units outstanding")).toBeVisible();

  expect((await post(page.request, "requests/" + id, { action: "cancel", version: 2 })).ok()).toBe(true);
  await visitor.getByRole("button", { name: "Refresh status" }).click();
  await expect(visitor.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(visitor.getByText("This request is closed. Do not use this link to arrange a donation.")).toBeVisible();
  await expect(visitor.getByText(/units outstanding/)).toHaveCount(0);
  await expect(visitor.getByRole("link", { name: "Check donor invitations" })).toHaveCount(0);
});

test("API ownership, clinical attestation and a suspended demo role fail closed", async ({ request }) => {
  await asRole(request, "attendant");
  const a = await post(request, "requests", fixture({ hospitalId: otherHospitalId }));
  expect(a.status()).toBe(201);
  const { id } = await a.json();
  expect((await post(request, "requests/" + id, { action: "verify", version: 1, reference: "AUDIT-REQ-123", reviewed: true })).status()).toBe(403);
  await asRole(request, "hospital");
  expect((await request.get("/api/requests/" + id)).status()).toBe(404);
  expect((await post(request, "requests/" + id, { action: "verify", version: 1, reference: "AUDIT-REQ-123", reviewed: true })).status()).toBe(404);
  expect((await post(request, "requests/" + id, { action: "verify", version: 1, reference: "AUDIT-REQ-123", reviewed: false })).status()).toBe(422);
  expect((await request.put("/api/requests/" + id, { data: {} })).status()).toBe(405);
  const response = await request.get("/api/me");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(Object.keys((await response.json()).user).sort()).toEqual(["contactVerified", "email", "id", "name", "orgId", "role"]);
  expect((await request.get("/api/health")).status()).toBe(200);
  expect((await request.get("/api/ready")).status()).toBe(200);
  expect((await request.get("/api/unknown")).status()).toBe(404);
  const manifest = await request.get("/manifest.webmanifest");
  expect((await manifest.json()).name).toBe("RaktSetu");
  expect((await request.get("/icon.svg")).ok()).toBe(true);
  await asRole(request, "platform_admin");
  expect((await post(request, "platform/" + hospitalId, { active: false })).ok()).toBe(true);
  try {
    expect((await post(request, "auth/demo", { role: "hospital" })).status()).toBe(404);
    expect((await (await request.get("/api/me")).json()).user.role).toBe("platform_admin");
  } finally {
    expect((await post(request, "platform/" + hospitalId, { active: true })).ok()).toBe(true);
  }
});

test("a protected request returns to its original detail after sign-in", async ({ page }) => {
  await asRole(page.request, "attendant");
  const result = await post(page.request, "requests", fixture({ bloodGroup: "O-", component: "red_cells" }));
  expect(result.status()).toBe(201);
  const { id } = await result.json();
  await post(page.request, "auth/logout", {});
  await page.goto("/requests/" + id);
  await page.getByRole("link", { name: "Use a sandbox account" }).click();
  await page.getByRole("button", { name: /^Patient attendant/ }).click();
  await expect(page).toHaveURL(origin + "/requests/" + id);
  await expect(page.getByText("Awaiting clinical verification", { exact: true })).toBeVisible();
});

test("stock hides an old quantity even when open on a previously fresh dashboard", async ({ page }) => {
  await switchRole(page, "blood_bank");
  await page.route("**/api/stock", route => route.fulfill({
    json: [{ bloodGroup: "O+", component: "plasma", units: 27, hospital: "Synthetic centre", contact: null,
      observedAt: new Date(Date.now() - 7 * 3_600_000).toISOString(), source: "Test snapshot", stale: false, synthetic: true }],
  }));
  await page.goto("/stock");
  await expect(page.getByText("Stale observation")).toBeVisible();
  await expect(page.getByText(/Quantity withheld pending a fresh observation/)).toBeVisible();
  await expect(page.getByText(/27 observed/)).toHaveCount(0);
});
