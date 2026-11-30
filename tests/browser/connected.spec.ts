import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { dateLabel, istInput } from "../../src/lib/domain";

const origin = "http://localhost:3100";
const password = "generated-for-browser-tests-only";
const adminEmail = "test-admin@example.invalid";
const bootstrapCode = "t".repeat(43);
const a11yTags = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

function post(request: APIRequestContext, path: string, data: unknown) {
  return request.post("/api/" + path, { data, headers: { origin, "idempotency-key": randomUUID() } });
}

async function createAccount(page: Page, mode: string, email: string, name: string, code?: string) {
  await page.goto("/signin?mode=" + mode);
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  if (code) await page.getByLabel("Invitation code").fill(code);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: code ? "Activate account" : "Create account" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
}

async function issueRequesterOtp(page: Page, phone = "9000000000") {
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Get OTP", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Enter OTP" })).toBeVisible();
  return (await page.getByText(/^\d{6}$/).textContent())!;
}

async function verifyRequesterOtp(page: Page, code: string) {
  await page.getByLabel("One-time code").fill(code);
  await page.getByRole("button", { name: "Verify OTP" }).click();
}

test("animated Welcome leads to the role sign-in options without workspace or demo shortcuts", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect((await new AxeBuilder({ page }).withTags(a11yTags).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("splash-mobile.png"), fullPage: true });
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Demo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /workspace/i })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("roles-mobile.png"), fullPage: true });
  await page.getByRole("link", { name: /^Requester/ }).click();
  await expect(page).toHaveURL(/\/requester$/);
  await expect(page.getByRole("heading", { name: "Enter your phone number" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Demo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /demo otp/i })).toHaveCount(0);
  await expect(page.getByText("Training OTP", { exact: true })).toHaveCount(0);
  await page.getByLabel("Phone number").fill("123");
  await page.getByRole("button", { name: "Get OTP", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("10-digit");
  await issueRequesterOtp(page, "+91 90000 00123");
  await expect(page.getByText(/•••••• 0123/)).toBeVisible();
  await expect(page.getByLabel("Phone number")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button", { name: "Change number" }).click();
  await expect(page.getByLabel("Phone number")).toHaveValue("+91 90000 00123");
  await page.getByRole("link", { name: "Choose another role" }).click();
  await expect(page.getByRole("link", { name: /^Blood centre/ })).toHaveCount(0);
  for (const [role, title] of [
    ["Donor", "Donor sign-in"],
    ["Hospital or blood centre", "Institution sign-in"], ["Administrator", "Administrator sign-in"],
  ]) {
    await page.getByRole("link", { name: new RegExp("^" + role) }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Fill demo credentials", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Change role" }).click();
  }
});

test("a slow workspace sign-in shows animated progress and restores the form on error", async ({ page }) => {
  let resume!: () => void;
  const waitForProgress = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/api/auth/login", async route => {
    await waitForProgress;
    await route.fulfill({ status: 401, json: { code: "SIGN_IN", error: "That login did not match." } });
  });
  await page.goto("/signin");
  await page.getByLabel("Email", { exact: true }).fill("slow@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  try {
    const progress = page.getByRole("status", { name: "Checking your account" });
    await expect(progress).toBeVisible();
    const changingText = progress.getByText("Preparing your next screen");
    await expect.poll(() => changingText.evaluate(element => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.8);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
  } finally { resume(); }
  await expect(page.getByRole("alert").filter({ hasText: "That login did not match." })).toBeVisible();
  await expect(page.getByRole("status", { name: "Checking your account" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
});

test("requester signs in only with OTP and the agent asks and collects one field at a time", async ({ page, playwright }) => {
  const other = await playwright.request.newContext({ baseURL: origin });
  const attemptedRegistration = await post(other, "auth/register", {
    role: "attendant", email: "disabled@example.invalid", name: "Old login", password,
  });
  expect(attemptedRegistration.status()).toBe(422);
  await page.goto("/signin?mode=requester");
  await expect(page.getByRole("heading", { name: "Enter your phone number" })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  const code = await issueRequesterOtp(page);
  expect(code).toMatch(/^\d{6}$/);
  expect((await post(other, "auth/requester-verify", { code })).status()).toBe(422);
  await other.dispose();
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  expect((await post(page.request, "auth/requester-verify", { code: wrong })).status()).toBe(422);
  await verifyRequesterOtp(page, code);
  await expect(page.getByText(/What blood group is on the hospital requisition/)).toBeVisible();
  expect((await post(page.request, "auth/requester-verify", { code })).status()).toBe(422);

  const deadline = new Date(Date.now() + 86_400_000).toISOString();
  await page.addInitScript(phrases => {
    const heard: string[] = [];
    Object.defineProperty(window, "testSpokenPrompts", { value: heard });
    Object.defineProperty(window.speechSynthesis, "speak", { value: (utterance: SpeechSynthesisUtterance) => heard.push(utterance.text) });
    class TestRecognition {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        const answer = phrases.shift();
        setTimeout(() => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: answer } }] });
          this.onend?.();
        }, 80);
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: TestRecognition });
  }, ["B positive", "plasma", "Anvaya Demo Hospital in Kochi", dateLabel(deadline)]);
  await page.goto("/demo?mode=accounts&role=requester");
  await verifyRequesterOtp(page, await issueRequesterOtp(page));
  const microphone = page.getByRole("button", { name: "Tap to speak" });
  await expect(microphone).toBeVisible();
  await microphone.click();
  await page.getByRole("checkbox", { name: /microphone access/ }).check();
  for (const question of [/What blood group/, /Which blood component/, /How many units/, /Which hospital is treating/, /When does the hospital need/]) {
    await expect(page.getByText(question)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Review request details" })).toBeVisible();
    const spoken = await page.evaluate(() => Reflect.get(window, "testSpokenPrompts") as string[]);
    expect(spoken.at(-1)).toMatch(question);
    if (question.source === "How many units") {
      await page.getByText("Type an answer", { exact: true }).click();
      await page.getByLabel("Type or paste your answer").fill("two");
      await page.getByRole("button", { name: "Check answer" }).click();
    } else await microphone.click();
  }
  await expect(page.getByRole("heading", { name: "Review request details" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
  await expect(page.getByLabel("Units", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Deadline (IST)", { exact: true })).toHaveValue(istInput(deadline));
  await page.getByRole("checkbox", { name: /I checked the blood group/ }).check();
  await page.getByRole("button", { name: "Confirm details" }).click();
  await expect(page.getByText("Training request confirmed.")).toBeVisible();
});

test("Wispr transcript previews the editable request fields before it is applied", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo?mode=accounts&role=requester");
  await verifyRequesterOtp(page, await issueRequesterOtp(page));
  await expect(page.getByRole("heading", { name: "Review request details" })).toBeVisible();
  const review = page.getByRole("region", { name: "Review request details" });
  await expect(page.getByRole("region", { name: "Live request details" })).toHaveCount(0);
  const transcript = page.getByRole("textbox", { name: "Request transcript" });
  await expect(transcript).toBeHidden();
  await page.locator("summary").filter({ hasText: "Dictate with Wispr Flow" }).click();
  await expect(transcript).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /microphone access/ })).toHaveCount(0);
  const deadline = new Date(Date.now() + 86_400_000).toISOString();
  const text = `Be positive plus, two units of plasma at Rajagiri Hospital Ernakulam by ${dateLabel(deadline)}`;
  await transcript.fill(text);
  await expect(review.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
  await expect(review.getByLabel("Hospital", { exact: true })).toHaveValue("Rajagiri Hospital, Ernakulam");
  await expect(review.getByRole("button", { name: "Confirm details" })).toBeDisabled();
  await page.getByRole("button", { name: "Check details" }).click();
  await expect(review.getByText("Apply the transcript before editing or confirming these fields.")).toHaveCount(0);
  await expect(review.getByLabel("Hospital", { exact: true })).toHaveValue("Rajagiri Hospital, Ernakulam");
  await expect(review.getByLabel("Deadline (IST)", { exact: true })).toHaveValue(istInput(deadline));
  await expect(review.getByRole("button", { name: "Confirm details" })).toBeDisabled();
  await review.getByRole("checkbox", { name: /I checked the blood group/ }).check();
  await review.getByRole("button", { name: "Confirm details" }).click();
  await expect(page.getByText("Training request confirmed.")).toBeVisible();
});

test("training dashboards control and display the same request across roles", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/signin");
  await page.getByRole("link", { name: "Use demo accounts" }).click();
  const signIn = async (email: string, password: string) => {
    await page.getByLabel("Demo email").fill(email);
    await page.getByLabel("Demo password").fill(password);
    await page.getByRole("button", { name: "Sign in to Demo" }).click();
  };
  await signIn("admin.raktsetu@gmail.com", "WrongPass#0000!");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("do not match");
  await signIn("admin.raktsetu@gmail.com", "RaktSetu#Adm94!");
  await expect(page.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Institution access" })).toBeVisible();
  const switchAccount = page.getByRole("button", { name: "Switch demo account" });
  const institution = page.getByRole("article", { name: "Anvaya Hospital" });
  await institution.getByRole("button", { name: "Suspend institution" }).click();
  await switchAccount.click();
  await signIn("hosndbc.raktsetu@gmail.com", "RaktSetu#Hsp72!");
  await expect(page.getByText("The demo institution is suspended.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm clinical verification" })).toHaveCount(0);
  await switchAccount.click();
  await signIn("admin.raktsetu@gmail.com", "RaktSetu#Adm94!");
  await institution.getByRole("button", { name: "Enable institution" }).click();
  await page.getByLabel("Institution name").fill("New Training Centre");
  await page.getByRole("button", { name: "Add institution" }).click();
  await expect(page.getByRole("article", { name: "New Training Centre" })).toBeVisible();
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await expect(page.getByText("Added New Training Centre in Kochi")).toBeVisible();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("admin-dashboard.png"), fullPage: true });
  await switchAccount.click();
  await signIn("hosndbc.raktsetu@gmail.com", "RaktSetu#Hsp72!");
  await expect(page.getByRole("region", { name: "Request volume by day" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("hospital-dashboard.png"), fullPage: true });
  await page.getByRole("button", { name: "Confirm clinical verification" }).click();
  await expect(page.getByRole("region", { name: "Red cell stock by blood group" })).toBeVisible();
  for (const name of ["Check sample availability", "Invite demo donors"]) {
    await page.getByRole("button", { name }).click();
  }
  await expect(page.getByRole("button", { name: "Accept demo invitation" })).toHaveCount(0);
  await switchAccount.click();
  await signIn("donor.raktsetu@gmail.com", "RaktSetu#Dnr58!");
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(page.getByText("Aarav Menon · B+ · Kochi")).toBeVisible();
  const go = page.getByRole("article", { name: "Invitation at Anvaya Hospital" });
  const skip = page.getByRole("article", { name: "Invitation at Dayal Hospital" });
  await skip.getByRole("button", { name: "Decline" }).click();
  await go.getByRole("button", { name: "Accept" }).click();
  await expect(go.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(skip.getByText("Declined", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Donation location" }).selectOption("Anvaya Hospital · Kochi");
  await expect(skip).toHaveCount(0);
  await page.getByRole("combobox", { name: "Donation location" }).selectOption("");
  await page.screenshot({ path: testInfo.outputPath("donor-dashboard.png"), fullPage: true });
  await switchAccount.click();
  await signIn("hosndbc.raktsetu@gmail.com", "RaktSetu#Hsp72!");
  await page.getByRole("button", { name: "Record 1 confirmed unit" }).click();
  await page.getByRole("button", { name: "Record final confirmed unit" }).click();
  await switchAccount.click();
  await page.getByRole("button", { name: "Requester", exact: true }).click();
  await verifyRequesterOtp(page, await issueRequesterOtp(page));
  await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
  await expect(page.getByText("Fulfilled", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect((await page.request.get("/api/me").then(response => response.json())).user).toBeNull();
  expect((await page.request.get("/api/platform")).status()).toBe(401);
});

test("four workspaces share verification, donor response and fulfillment", async ({ page: requester, browser }, testInfo) => {
  const adminContext = await browser.newContext();
  const donorContext = await browser.newContext({ viewport: { width: 320, height: 800 } });
  const hospitalContext = await browser.newContext();
  const coordinatorContext = await browser.newContext();
  const otherContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const donor = await donorContext.newPage();
  const hospital = await hospitalContext.newPage();
  const coordinator = await coordinatorContext.newPage();
  try {
    await requester.setViewportSize({ width: 320, height: 800 });
    await requester.goto("/");
    await requester.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(requester.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    expect(await requester.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect((await new AxeBuilder({ page: requester }).withTags(a11yTags).analyze()).violations).toEqual([]);
    await requester.screenshot({ path: testInfo.outputPath("connected-mobile.png"), fullPage: true });
    expect((await post(requester.request, "auth/demo", { role: "platform_admin" })).status()).toBe(404);
    await requester.goto("/demo");
    expect((await requester.request.get("/api/me").then(response => response.json())).user).toBeNull();

    await createAccount(admin, "invite", adminEmail, "Training Admin", bootstrapCode);
    await expect(admin.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
    expect((await post(otherContext.request, "auth/claim", { email: adminEmail, password, name: "Another Admin", code: bootstrapCode })).status()).toBe(422);
    await admin.getByRole("link", { name: /^Institution administration/ }).click();
    await admin.getByLabel("Institution name").fill("River Training Hospital");
    await admin.getByRole("combobox", { name: "City", exact: true }).selectOption("Kochi");
    await admin.getByLabel("Latitude").fill("9.97");
    await admin.getByLabel("Longitude").fill("76.28");
    await admin.getByLabel(/Alternate names/).fill("River Clinic");
    await admin.getByRole("button", { name: "Add institution" }).click();
    await expect(admin.getByText("Institution added to the requester directory.")).toBeVisible();
    async function invite(email: string, role: string) {
      await admin.getByLabel("Staff email").fill(email);
      await admin.getByRole("combobox", { name: "Institution", exact: true }).selectOption({ label: "River Training Hospital · Kochi" });
      await admin.getByRole("combobox", { name: "Staff role" }).selectOption(role);
      await admin.getByRole("button", { name: "Create invitation" }).click();
      await expect(admin.getByRole("heading", { name: "Invitation for " + email })).toBeVisible();
      return admin.getByLabel("Single-use invitation code").inputValue();
    }
    const hospitalEmail = "clinician@example.invalid";
    const hospitalCode = await invite(hospitalEmail, "hospital");
    expect((await post(otherContext.request, "auth/claim", { email: "other@example.invalid", password, name: "Another Account", code: hospitalCode })).status()).toBe(422);
    await createAccount(hospital, "invite", hospitalEmail, "Training Clinician", hospitalCode);
    await expect(hospital.getByRole("heading", { name: "Institution dashboard" })).toBeVisible();
    expect((await post(otherContext.request, "auth/claim", { email: hospitalEmail, password, name: "Training Clinician", code: hospitalCode })).status()).toBe(422);
    const coordinatorEmail = "centre@example.invalid";
    await createAccount(coordinator, "invite", coordinatorEmail, "Training Coordinator", await invite(coordinatorEmail, "blood_bank"));
    await expect(coordinator.getByRole("heading", { name: "Institution dashboard" })).toBeVisible();
    const otherInstitution = await post(admin.request, "platform/institutions", { name: "Hill Training Hospital", city: "Kochi", latitude: 9.97, longitude: 76.28, aliases: [] });
    expect(otherInstitution.status()).toBe(201);
    const otherEmail = "hill-clinician@example.invalid";
    const otherInvite = await post(admin.request, "platform/invite", { email: otherEmail, orgId: (await otherInstitution.json()).id, role: "hospital" });
    expect(otherInvite.status()).toBe(201);
    expect((await post(otherContext.request, "auth/claim", { email: otherEmail, password, name: "Hill Clinician", code: (await otherInvite.json()).code })).status()).toBe(201);

    await createAccount(donor, "donor", "donor@example.invalid", "Training Donor");
    await expect(donor.getByRole("heading", { name: "Donations", exact: true })).toBeVisible();
    expect((await post(donor.request, "donor", { bloodGroup: "B+", components: ["plasma"], city: "Kochi", radius: 10, consent: true, available: true })).status()).toBe(200);
    expect((await donor.request.get("/api/platform")).status()).toBe(403);

    await requester.goto("/requester");
    await verifyRequesterOtp(requester, await issueRequesterOtp(requester));
    await requester.locator("summary").filter({ hasText: "Dictate with Wispr Flow" }).click();
    const deadline = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const transcript = `Two units of B positive plasma at River Clinic by ${dateLabel(deadline)}`;
    await requester.getByRole("textbox", { name: "Request transcript" }).fill(transcript);
    await requester.getByRole("button", { name: "Check details" }).click();
    await expect(requester.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
    await expect(requester.getByRole("button", { name: "Confirm and submit request" })).toBeDisabled();
    await requester.getByRole("textbox", { name: "Request transcript" }).fill("At Unknown Training Hospital");
    await expect(requester.getByRole("combobox", { name: "Hospital", exact: true })).toHaveValue("");
    await requester.getByRole("button", { name: "Check details" }).click();
    await expect(requester.getByText(/Heard “Unknown Training Hospital”/)).toBeVisible();
    await expect(requester.getByText("Apply the transcript before editing or confirming these fields.")).toHaveCount(0);
    await expect(requester.getByRole("combobox", { name: "Hospital", exact: true })).toHaveValue("");
    await requester.goto("/request/new");
    await requester.getByLabel("Text to check").fill(transcript);
    await requester.getByRole("button", { name: "Check details" }).click();
    await expect(requester.getByRole("combobox", { name: "Blood group", exact: true })).toHaveValue("B+");
    await expect(requester.getByRole("combobox", { name: "Blood component", exact: true })).toHaveValue("plasma");
    await expect(requester.getByLabel("Deadline (IST)", { exact: true })).toHaveValue(istInput(deadline));
    await expect(requester.getByRole("combobox", { name: "Hospital", exact: true })).toHaveValue(/River Training Hospital/);
    await requester.getByRole("checkbox", { name: /I checked the blood group/ }).check();
    await requester.getByRole("button", { name: "Confirm and submit request" }).click();
    await expect(requester.getByText("Awaiting clinical verification", { exact: true })).toBeVisible();
    const requestURL = requester.url();
    const id = requestURL.split("/").at(-1);
    expect((await otherContext.request.get("/api/requests/" + id)).status()).toBe(404);

    await hospital.getByRole("link", { name: /^Institution desk/ }).click();
    await expect(hospital.getByRole("heading", { name: "Institution dashboard" })).toBeVisible();
    await expect(hospital.getByRole("region", { name: "Blood stock" })).toBeVisible();
    await hospital.goto(requestURL);
    await hospital.getByLabel("Requisition reference").fill("TRAINING-REQ-001");
    await hospital.getByRole("checkbox", { name: /institutional requisition/ }).check();
    await hospital.getByRole("button", { name: "Confirm clinical verification" }).click();
    await expect(hospital.getByText("Clinically verified", { exact: true })).toBeVisible();

    await coordinator.goto(requestURL);
    await coordinator.getByRole("button", { name: "Invite opted-in donors" }).click();
    await expect(coordinator.getByText("Coordinating donors", { exact: true })).toBeVisible();
    await donor.getByRole("link", { name: /^Donations/ }).click();
    await donor.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(donor.getByRole("article", { name: "Invitation at River Training Hospital" }).getByText("Accepted", { exact: true })).toBeVisible();
    await coordinator.reload();
    await expect(coordinator.getByText("accepted", { exact: true })).toBeVisible();
    await coordinator.getByLabel("Outcome reference").fill("TRAINING-OUT-001");
    await coordinator.getByLabel("Units confirmed").fill("2");
    await coordinator.getByRole("checkbox", { name: /I confirmed the fulfilled/ }).check();
    await coordinator.getByRole("button", { name: "Record fulfilled units" }).click();
    await expect(coordinator.getByText("Fulfilled", { exact: true })).toBeVisible();
    await requester.reload();
    await expect(requester.getByText("Fulfilled", { exact: true })).toBeVisible();
  } finally {
    await Promise.all([adminContext, donorContext, hospitalContext, coordinatorContext, otherContext].map(context => context.close()));
  }
});
