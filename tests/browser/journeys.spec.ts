
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { dateLabel, istInput } from "../../src/lib/domain";

const origin = "http://localhost:3100";
const hospitalId = "10000000-0000-4000-8000-000000000001";
const tomorrow = () => istInput(new Date(Date.now() + 86_400_000).toISOString());
const headers = { origin };

async function demo(page: Page, role: string) {
  await page.goto("/demo");
  await page.getByRole("button", { name: new RegExp("^" + role) }).click();
  await expect(page).not.toHaveURL(/\/demo$/);
}
async function post(request: APIRequestContext, resource: string, data: unknown, key?: string) {
  return request.post("/api/" + resource, { data, headers: { ...headers, ...(key ? { "idempotency-key": key } : {}) } });
}

test("voice → review → verification → donor response → fulfillment → live share", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await demo(page, "Patient attendant");
  const deadline = new Date(Date.now() + 86_400_000).toISOString();
  await page.addInitScript(spokenDeadline => {
    const phrases = [
      "Ente achanu B positive blood randu unit venam. Anvaya Hospitalil aanu. Naale ravile surgery.",
      "Packed red cells",
      spokenDeadline,
    ];
    class SpeechMock {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        const phrase = phrases.shift();
        setTimeout(() => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: phrase } }] });
          this.onend?.();
        }, 100);
      }
      stop() { this.onend?.(); }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: SpeechMock });
  }, dateLabel(deadline));
  await page.goto("/");
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await page.getByRole("checkbox", { name: /microphone access/ }).check();
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await expect(page.getByText(/Blood component · Please confirm/)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
  await expect(page.getByLabel("Units", { exact: true })).toHaveValue("2");
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await expect(page.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("red_cells");
  await expect(page.getByText(/Deadline \(IST\) · Please confirm/)).toBeVisible();
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await expect(page.getByLabel("Deadline (IST)", { exact: true })).toHaveValue(istInput(deadline));
  await page.getByRole("checkbox", { name: /I checked the blood group/ }).check();
  await page.getByRole("button", { name: "Confirm and submit request" }).click();
  await expect(page.getByText("Awaiting clinical verification", { exact: true })).toBeVisible();
  const requestURL = page.url();

  await page.getByRole("button", { name: "Create share link" }).click();
  const share = await page.getByLabel("Share link", { exact: true }).inputValue();
  const shareContext = await browser.newContext();
  const sharePage = await shareContext.newPage();
  await sharePage.goto(share);
  await expect(sharePage.getByText("Clinical details will appear after hospital verification.")).toBeVisible();

  await demo(page, "Hospital coordinator");
  await expect(page.getByRole("heading", { name: "Coordination dashboard" })).toBeVisible();
  await expect(page.getByText("Awaiting verification", { exact: true })).toBeVisible();
  await page.goto(requestURL);
  await page.getByLabel("Requisition reference").fill("DEMO-REQ-001");
  await page.getByRole("checkbox", { name: /institutional requisition/ }).check();
  await page.getByRole("button", { name: "Confirm clinical verification" }).click();
  await expect(page.getByText("Clinically verified", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mark availability check started" }).click();
  await expect(page.getByText("Checking availability", { exact: true })).toBeVisible();
  await sharePage.reload();
  await expect(sharePage.getByText("2 of 2 units outstanding")).toBeVisible();

  await demo(page, "Blood bank coordinator");
  await expect(page.getByText("Unconfirmed observation")).toBeVisible();
  await page.goto(requestURL);
  await page.getByRole("button", { name: "Invite opted-in donors" }).click();
  await expect(page.getByText("Coordinating donors", { exact: true })).toBeVisible();

  await demo(page, "Blood donor");
  await page.getByRole("link", { name: "Open donor invitations" }).click();
  await expect(page.getByText(/Simulated delivery/)).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.getByText("accepted", { exact: true })).toBeVisible();

  await demo(page, "Blood bank coordinator");
  await page.goto(requestURL);
  await expect(page.getByText("0 of 2", { exact: true })).toBeVisible();
  const fulfill = async (reference: string) => {
    await page.getByLabel("Outcome reference").fill(reference);
    await page.getByLabel("Units confirmed").fill("1");
    await page.getByRole("checkbox", { name: /I confirmed the fulfilled/ }).check();
    await page.getByRole("button", { name: "Record fulfilled units" }).click();
  };
  await fulfill("DEMO-OUT-001");
  await expect(page.getByText("Partially fulfilled", { exact: true })).toBeVisible();
  await sharePage.getByRole("button", { name: "Refresh status" }).click();
  await expect(sharePage.getByText("1 of 2 units outstanding")).toBeVisible();
  await fulfill("DEMO-OUT-002");
  await expect(page.getByText("Fulfilled", { exact: true })).toBeVisible();
  await expect(page.getByText("closed", { exact: true })).toBeVisible();
  await sharePage.reload();
  await expect(sharePage.getByText("0 of 2 units outstanding")).toBeVisible();

  await demo(page, "Patient attendant");
  await page.goto(requestURL);
  await page.getByRole("button", { name: "Revoke link" }).click();
  await expect(page.getByText("Share link revoked.", { exact: true })).toBeVisible();
  await sharePage.reload();
  await expect(sharePage.getByRole("main").getByRole("alert")).toContainText("invalid, expired or revoked");
  await shareContext.close();
  expect(errors).toEqual([]);
});

test("contradictory and stale forwarded requests are held for confirmation", async ({ page }) => {
  await page.goto("/request/new?mode=upload");
  await page.getByLabel("Text to check").fill("B negative aanu. Sorry, B positive. Two units at Anvaya Hospital. 2020-10-10T04:00Z");
  await page.getByRole("button", { name: "Check details" }).click();
  await expect(page.getByText(/Blood group · I heard conflicting/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm and submit request" })).toBeDisabled();
  await page.getByRole("combobox", { name: "Blood group", exact: true }).selectOption("B+");
  await page.getByRole("combobox", { name: "Blood component", exact: true }).selectOption("red_cells");
  await expect(page.getByText(/This deadline has passed/)).toBeVisible();
  await expect(page.getByLabel("Deadline (IST)", { exact: true })).toHaveValue("");
});

test("scope, request expiry, cancellation and subscription permissions", async ({ page, request }) => {
  const base = { bloodGroup: "O+", units: 4, hospitalId, component: "plasma", deadline: new Date(Date.now() + 60_000).toISOString(), language: "en-IN", source: "typed", urgency: "urgent", confirmed: true };
  expect((await post(request, "requests", base, randomUUID())).status()).toBe(401);
  expect((await request.post("/api/auth/demo", { data: { role: "attendant" }, headers: { origin: "https://other.invalid" } })).status()).toBe(403);
  expect((await post(request, "auth/register", { role: "platform_admin", email: "example@example.invalid", name: "Sample", password: "not-a-real-passphrase" })).status()).toBe(422);
  await post(request, "auth/demo", { role: "attendant" });
  const response = await post(request, "requests", base, randomUUID());
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  expect((await post(request, "requests/" + id, { action: "verify", reference: "TEST-123", reviewed: true, version: 1 }, randomUUID())).status()).toBe(403);
  const expires = await post(request, "requests", { ...base, bloodGroup: "AB+", units: 5, deadline: new Date(Date.now() + 2200).toISOString() }, randomUUID());
  expect(expires.status()).toBe(201);
  const expiring = await expires.json();
  await expect.poll(async () => (await (await request.get("/api/requests/" + expiring.id)).json()).request.status, { timeout: 10_000 }).toBe("expired");
  const forged = await request.post("/api/voice", { data: Buffer.from("not audio"), headers: { ...headers, "x-audio-consent": "accepted", "x-speech-language": "en-IN", "content-type": "audio/wav" } });
  expect(forged.status()).toBe(415);

  await demo(page, "Patient attendant");
  await page.goto("/requests/" + id);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await demo(page, "Organization administrator");
  await page.getByLabel("Illustrative subscription").selectOption("starter");
  await page.getByRole("button", { name: "Save organization settings" }).click();
  await expect(page.getByText("Sandbox organization settings saved.", { exact: true })).toBeVisible();
  await expect(page.getByText("Export metrics CSV", { exact: true })).toHaveCount(0);
  const csv = await page.request.get("/api/institution/export");
  expect(csv.status()).toBe(403);
});

test("320px layout, keyboard and accessibility for entry and review", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Tap to speak" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const tags = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("home-320.png"), fullPage: true });
  await page.getByRole("button", { name: "Try a demo voice request" }).click();
  await expect(page.getByRole("heading", { name: "Review request details" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect((await new AxeBuilder({ page }).withTags(tags).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.screenshot({ path: testInfo.outputPath("home-desktop.png"), fullPage: true });
});

test("denied microphone access keeps manual entry available", async ({ page }) => {
  await page.addInitScript(() => {
    class DeniedSpeech {
      onerror?: () => void;
      start() { setTimeout(() => this.onerror?.(), 0); }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: DeniedSpeech });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await page.getByRole("checkbox", { name: /microphone access/ }).check();
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Check microphone permission");
  await page.getByRole("link", { name: "Type instead" }).click();
  await expect(page.getByRole("heading", { name: "Type or paste the hospital request" })).toBeVisible();
});

test("Android WebView without AbortSignal.any can load intake and review", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "userAgent", { value: navigator.userAgent + " RaktSetuAndroid/1" });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Try a demo voice request" }).click();
  await expect(page.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
  await expect(page.getByRole("combobox", { name: "Hospital", exact: true })).toHaveValue("10000000-0000-4000-8000-000000000001");
  await expect(page.locator("#main-navigation button")).toHaveCount(0);
  await page.goto("/requests");
  await expect(page.getByText("Sign in to open this workspace.")).toBeVisible();
});

test("sign-in restores draft details and keeps volunteer interest separate from staff roles", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a demo voice request" }).click();
  await page.getByRole("combobox", { name: "Blood component", exact: true }).selectOption("red_cells");
  await page.getByLabel("Deadline (IST)", { exact: true }).fill(tomorrow());
  await page.getByRole("checkbox", { name: /I checked the blood group/ }).check();
  await page.getByRole("button", { name: "Confirm and submit request" }).click();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Use a sandbox account" }).click();
  await page.getByRole("button", { name: /^Patient attendant/ }).click();
  await expect(page.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("red_cells");
  await expect(page.getByRole("checkbox", { name: /I checked the blood group/ })).not.toBeChecked();
  await page.goto("/volunteer");
  await page.getByRole("combobox", { name: "City" }).selectOption("Kochi");
  await page.getByRole("button", { name: "Save volunteer interest" }).click();
  await expect(page.getByText("Volunteer interest saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "City" })).toHaveValue("Kochi");
  await page.getByRole("button", { name: "Withdraw interest" }).click();
  await expect(page.getByText("Volunteer interest withdrawn.")).toBeVisible();
  const staff = await page.request.get("/api/institution/metrics");
  expect(staff.status()).toBe(403);
});
