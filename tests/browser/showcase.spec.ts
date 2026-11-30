import { expect, test } from "@playwright/test";
import { istInput } from "../../src/lib/domain";

test("public intake opens without a gate and reviews the transcript using no coordination API", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const apiCalls: string[] = [];
  page.on("request", sent => { if (new URL(sent.url()).pathname.startsWith("/api/")) apiCalls.push(sent.url()); });
  expect((await page.goto("/"))?.status()).toBe(200);
  await expect(page.getByRole("link", { name: "Demo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tap to speak" })).toBeVisible();
  await page.locator(".wispr-in-card > summary").click();
  await expect(page.getByRole("heading", { name: "Dictate with Wispr Flow" })).toBeVisible();
  await expect(page.getByLabel("Request transcript")).toHaveValue("");
  await expect(page.getByText("Anvaya Demo Hospital")).toHaveCount(0);
  await page.getByLabel("Request transcript").evaluate(field => {
    if (field instanceof HTMLTextAreaElement) field.value = "We need two units of B-positive red cells at Sunrise Hospital tomorrow morning.";
  });
  await page.getByRole("button", { name: "Check details" }).click();
  const review = page.getByRole("region", { name: "Review request details" });
  await expect(review.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
  await expect(review.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("red_cells");
  await expect(review.getByLabel("Units", { exact: true })).toHaveValue("2");
  await expect(review.getByLabel("Hospital", { exact: true })).toHaveValue("Sunrise Hospital");
  await expect(review.getByText(/Deadline \(IST\) · Please confirm/)).toBeVisible();
  await review.getByText("What we heard", { exact: true }).click();
  await expect(review.getByText(/red cells at Sunrise Hospital/)).toBeVisible();
  const confirm = review.getByRole("button", { name: "Confirm details", exact: true });
  await expect(confirm).toBeDisabled();
  await review.getByLabel("Deadline (IST)", { exact: true }).fill(istInput(new Date(Date.now() + 86_400_000).toISOString()));
  await review.getByRole("checkbox", { name: /I checked the blood group/ }).check();
  await confirm.click();
  await expect(review.getByText(/Details confirmed on this device/)).toBeVisible();
  expect(apiCalls).toEqual([]);
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    overflowing: Array.from(document.querySelectorAll("body *"))
      .filter(element => element.getBoundingClientRect().right > innerWidth)
      .slice(0, 8).map(element => element.tagName + "." + element.className),
  }));
  expect(viewport.width, viewport.overflowing.join(", ")).toBe(320);
  expect((await (await request.get("/api/health")).json()).mode).toBe("showcase");
  expect((await request.get("/api/hospitals")).status()).toBe(404);
  expect((await request.post("/api/auth/demo", { data: { role: "platform_admin" } })).status()).toBe(404);
  expect((await request.post("/api/requests", { data: {} })).status()).toBe(404);
  await page.goto("/institution");
  await expect(page.getByRole("heading", { name: "Live coordination is unavailable" })).toBeVisible();
});

test("the original microphone opens the same editable RaktGuard review", async ({ page }) => {
  await page.addInitScript(() => {
    class TestSpeechRecognition {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        setTimeout(() => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Two units of O-negative plasma at City Hospital." } }] });
          this.onend?.();
        }, 80);
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: TestSpeechRecognition });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Tap to speak" }).click();
  await page.getByRole("checkbox", { name: /microphone access/ }).check();
  await page.getByRole("button", { name: "Tap to speak" }).click();
  const review = page.getByRole("region", { name: "Review request details" });
  await expect(review.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("O-");
  await expect(review.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("plasma");
  await expect(review.getByLabel("Hospital", { exact: true })).toHaveValue("City Hospital");
  await expect(review.getByRole("button", { name: "Confirm details", exact: true })).toBeDisabled();
});

test("the reported Rajagiri transcript fills clear fields and asks before setting AB+", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-30T08:14:00.000Z"));
  await page.goto("/request/new");
  await page.getByLabel("Text to check").fill("I need a be positive blood of Plasma to Rajagiri Hospital Ernakulam within 8 p.m. today I need it 5 units");
  await page.getByRole("button", { name: "Check details" }).click();
  const review = page.getByRole("region", { name: "Review request details" });
  const group = review.getByRole("combobox", { name: "Blood group", exact: true });
  await expect(group).toHaveValue("");
  await expect(review.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("plasma");
  await expect(review.getByLabel("Units", { exact: true })).toHaveValue("5");
  await expect(review.getByLabel("Hospital", { exact: true })).toHaveValue("Rajagiri Hospital, Ernakulam");
  await expect(review.getByLabel("Deadline (IST)", { exact: true })).toHaveValue("2026-11-30T20:00");
  const verify = review.getByRole("checkbox", { name: /I checked the blood group/ });
  await expect(verify).toBeDisabled();
  await review.getByRole("button", { name: "Use AB+", exact: true }).click();
  await expect(group).toHaveValue("AB+");
  await verify.check();
  await review.getByRole("button", { name: "Confirm details", exact: true }).click();
  await expect(review.getByText(/Details confirmed on this device/)).toBeVisible();
});

test("Demo has preloaded records and supports the full synthetic request lifecycle", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Demo", exact: true }).click();
  await expect(page.getByText("Demo mode · Synthetic data only")).toBeVisible();
  await expect(page.getByText("Awaiting clinical verification")).toBeVisible();
  await expect(page.getByText("Anvaya Demo Hospital", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Kochi Training Blood Centre")).toBeVisible();
  await expect(page.getByText("DEMO-4093", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Check details" }).click();
  await expect(page.getByRole("region", { name: "Demo dictation review" }).getByText("B+", { exact: true })).toBeVisible();
  for (const name of ["Confirm clinical verification", "Check sample availability", "Invite demo donors", "Accept demo invitation", "Record 1 confirmed unit", "Record final confirmed unit"]) {
    await page.getByRole("button", { name }).click();
  }
  await expect(page.getByText("Fulfilled", { exact: true })).toBeVisible();
  await expect(page.getByText("2 of 2 units confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("Awaiting clinical verification")).toBeVisible();
  await page.getByRole("link", { name: "Exit demo" }).click();
  await expect(page.getByRole("button", { name: "Tap to speak" })).toBeVisible();
  await expect(page.locator("#wispr-transcript")).toHaveValue("");
  await expect(page.getByText("DEMO-4107", { exact: false })).toHaveCount(0);
});
