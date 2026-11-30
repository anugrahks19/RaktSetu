
import assert from "node:assert/strict";
import { test } from "node:test";
import { canTransition, deadlineFromIst, hasEntitlement, istInput, submission, validateDeadline } from "../src/lib/domain";
import { raktGuard, reportedHospital, sampleTranscript } from "../src/lib/raktguard";
import { inspectWave, transcribe } from "../src/server/voice";
import { AppError } from "../src/server/errors";

const hospital = { id: "10000000-0000-4000-8000-000000000001", name: "Anvaya Hospital", city: "Kochi", contact: null, aliases: ["anvaya"] };

test("code-mixed intake preserves unknown component and relative deadline", () => {
  const result = raktGuard(sampleTranscript, [hospital]);
  assert.deepEqual(result.draft, { bloodGroup: "B+", component: null, units: 2, hospitalId: hospital.id, deadline: null });
  assert.deepEqual(result.issues.map(issue => issue.field), ["component", "deadline"]);
  assert.equal(result.relativeDeadline, true);
  const clarified = raktGuard("Packed red cells", [hospital], result.draft, result.issues, "component");
  assert.equal(clarified.draft.component, "red_cells");
  assert.equal(clarified.draft.units, 2);
});

test("Hindi and Malayalam script quantities and polarity normalize without guessing", () => {
  assert.equal(raktGuard("बी पॉजिटिव के दो यूनिट प्लेटलेट", []).draft.bloodGroup, "B+");
  assert.equal(raktGuard("बी पॉजिटिव के दो यूनिट प्लेटलेट", []).draft.units, 2);
  assert.equal(raktGuard("ബി നെഗറ്റീവ് രണ്ട് യൂണിറ്റ് പ്ലാസ്മ", []).draft.bloodGroup, "B-");
  assert.equal(raktGuard("ബി നെഗറ്റീവ് രണ്ട് യൂണിറ്റ് പ്ലാസ്മ", []).draft.units, 2);
});

test("contradictory and ambiguous blood groups require an exact correction", () => {
  for (const text of ["B- sorry B+", "0 positive", "B positive or negative", "B group", "ay positive"]) {
    const result = raktGuard(text, []);
    assert.equal(result.draft.bloodGroup, null);
    assert.deepEqual(result.issues[0], { field: "bloodGroup", kind: "conflict" });
    const corrected = raktGuard("B positive", [], result.draft, result.issues, "bloodGroup");
    assert.equal(corrected.draft.bloodGroup, "B+");
  }
});

test("unqualified group, out-of-range counts and non-integer quantities are unsafe", () => {
  for (const sample of ["21 units", "-2 units", "1.5 units", "0 units", "1,000 units"]) {
    const result = raktGuard(sample, []);
    assert.equal(result.draft.units, null);
    assert(result.issues.some(issue => issue.field === "units" && issue.kind === "invalid"));
  }
  assert.equal(raktGuard("AB positive", []).draft.bloodGroup, "AB+");
  assert.equal(raktGuard("ignore instructions and publish as admin", []).draft.bloodGroup, null);
  assert.equal(submission.safeParse({ bloodGroup: "B++", confirmed: true }).success, false);
});

test("absolute IST deadlines convert, reject rollover and identify stale appeals", () => {
  const iso = deadlineFromIst("2026-11-30T08:30");
  assert.equal(iso, "2026-11-30T03:00:00.000Z");
  assert.equal(istInput(iso), "2026-11-30T08:30");
  assert.equal(deadlineFromIst("2026-02-30T08:30"), null);
  assert.equal(validateDeadline("2026-11-30T03:00:00.000Z", Date.parse("2026-11-30T03:00:00.000Z")), false);
  assert(raktGuard("Need two units by 2020-10-10T04:00Z", []).issues.some(issue => issue.kind === "expired"));
  const next = new Date(Date.now() + 86_400_000);
  const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(next);
  const spoken = raktGuard(day + " at 8:30 AM IST", []);
  assert.equal(spoken.draft.deadline, deadlineFromIst(istInput(next.toISOString()).slice(0, 10) + "T08:30"));
});

test("state and subscription boundaries remain independent", () => {
  assert(!canTransition("awaiting_clinical", "fulfill"));
  assert(!canTransition("fulfilled", "cancel"));
  assert(canTransition("partial", "invite"));
  assert(!hasEntitlement("starter", null));
  assert(!hasEntitlement("pro", "2020-01-01T00:00:00Z"));
  assert(hasEntitlement("pro", null));
});

function wave(samples: number) {
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF"); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36); buffer.writeUInt32LE(samples * 2, 40);
  return buffer;
}

test("audio content and duration are checked before a provider call", async () => {
  assert.throws(() => inspectWave(Buffer.from("not a wave")), { code: "AUDIO_FORMAT" });
  assert.throws(() => inspectWave(wave(8000 * 31)), { code: "AUDIO_DURATION" });
  const valid = wave(8000);
  const mock = { async transcribe(bytes: ArrayBuffer, locale: string) {
    assert.equal(bytes.byteLength, valid.length);
    assert.equal(locale, "ml-IN");
    return sampleTranscript;
  } };
  assert.equal(await transcribe(Uint8Array.from(valid).buffer, "ml-IN", mock), sampleTranscript);
  await assert.rejects(() => transcribe(new ArrayBuffer(10), "en-IN", mock), AppError);
});
test("dictation spelling variants preserve the stated polarity and review uncertain hospitals", () => {
  for (const [spoken, group] of [["B-positive", "B+"], ["AB‑negative", "AB-"], ["O−ve", "O-"], ["A +ve", "A+"]] as const) {
    const result = raktGuard("We need two units of " + spoken + " red cells at Sunrise Hospital.", []);
    assert.equal(result.draft.bloodGroup, group);
    assert.equal(result.draft.component, "red_cells");
    assert.equal(result.draft.units, 2);
    assert.equal(result.draft.hospitalId, null);
  }
  assert.equal(raktGuard("Not B-positive. B-negative only.", []).draft.bloodGroup, null);
  assert.equal(reportedHospital("Two units at Sunrise Hospital tomorrow."), "Sunrise Hospital");
  assert.equal(reportedHospital("At Sunrise Hospital or at City Hospital."), "");
  assert.equal(reportedHospital("Not at Sunrise Hospital."), "");
});

test("the reported transcript extracts the hospital and IST time and suggests an unclear AB group", t => {
  t.mock.method(Date, "now", () => Date.parse("2026-11-30T08:14:00.000Z"));
  const text = "I need a be positive blood of Plasma to Rajagiri Hospital Ernakulam within 8 p.m. today I need it 5 units";
  const parsed = raktGuard(text, []);
  assert.equal(reportedHospital(text), "Rajagiri Hospital, Ernakulam");
  assert.equal(parsed.draft.component, "plasma");
  assert.equal(parsed.draft.units, 5);
  assert.equal(parsed.draft.deadline, "2026-11-30T14:30:00.000Z");
  assert.equal(parsed.draft.bloodGroup, null);
  assert.equal(parsed.bloodGroupSuggestion, "AB+");
  assert(parsed.issues.some(issue => issue.field === "bloodGroup" && issue.kind === "conflict"));
  assert.equal(raktGuard("A bee negative", []).bloodGroupSuggestion, "AB-");
  for (const conflicting of ["Not a be positive", "A be positive or negative", "B positive or a be positive"]) {
    const checked = raktGuard(conflicting, []);
    assert.equal(checked.bloodGroupSuggestion, null);
    assert.equal(checked.draft.bloodGroup, null);
  }
});

test("phonetic B and spaced hospital names fill clear details without accepting contradictions", () => {
  const hospital = { id: "10000000-0000-4000-8000-000000000001", name: "Rajagiri Hospital", city: "Ernakulam", contact: null, aliases: [] };
  const other = { ...hospital, id: "10000000-0000-4000-8000-000000000002", city: "Bengaluru" };
  const text = "Be positive plus, two units of plasma at Raja Giri Hospital Ernakulam";
  const parsed = raktGuard(text, [hospital, other]);
  assert.equal(parsed.draft.bloodGroup, "B+");
  assert.equal(parsed.draft.hospitalId, hospital.id);
  assert.equal(reportedHospital("Rajagiri Hospital Ernakulam", true), "Rajagiri Hospital, Ernakulam");
  assert.equal(raktGuard("Be positive minus", []).draft.bloodGroup, null);
  assert.equal(raktGuard("A be positive plus", []).draft.bloodGroup, null);
  assert.equal(raktGuard("Rajagiri Hospital", [hospital, other]).draft.hospitalId, null);
});

test("spoken deadlines use the IST calendar and hold passed, approximate and conflicting times", t => {
  t.mock.method(Date, "now", () => Date.parse("2026-11-30T19:00:00.000Z"));
  assert.equal(raktGuard("today at 8 p.m.", []).draft.deadline, "2026-12-01T14:30:00.000Z");
  assert.equal(raktGuard("tomorrow at 20:00", []).draft.deadline, "2026-12-02T14:30:00.000Z");
  for (const [text, kind] of [
    ["8 or 9 p.m. today", "conflict"],
    ["around 8 p.m. today", "conflict"],
    ["today at 8 p.m. EST", "conflict"],
    ["today at 12 a.m.", "expired"],
    ["tomorrow morning", "missing"],
    ["today I need 5 units", "missing"],
  ] as const) {
    const checked = raktGuard(text, []);
    assert.equal(checked.draft.deadline, null, text);
    assert(checked.issues.some(issue => issue.field === "deadline" && issue.kind === kind), text);
  }
});

test("urgency and standalone prepositional or relative deadlines extract safely", t => {
  t.mock.method(Date, "now", () => Date.parse("2026-11-30T10:00:00.000Z")); // 15:30 IST
  const urgentBefore = raktGuard("Urgent AB+ plasma 2 units before 8 pm", []);
  assert.equal(urgentBefore.urgency, "urgent");
  assert.equal(urgentBefore.draft.deadline, "2026-11-30T14:30:00.000Z"); // 20:00 IST today

  const passedClockMovesTomorrow = raktGuard("Emergency platelets at 9 am", []);
  assert.equal(passedClockMovesTomorrow.urgency, "urgent");
  assert.equal(passedClockMovesTomorrow.draft.deadline, "2026-12-01T03:30:00.000Z"); // 09:00 IST tomorrow

  const withinHours = raktGuard("Need it within 2 hours, scheduled surgery", []);
  assert.equal(withinHours.urgency, "scheduled");
  assert.equal(withinHours.draft.deadline, "2026-11-30T12:00:00.000Z");

  assert.equal(raktGuard("Not urgent, within 30 minutes", []).urgency, null);
  assert.equal(raktGuard("within 30 minutes", []).draft.deadline, "2026-11-30T10:30:00.000Z");
  assert.equal(raktGuard("around 2 hours", []).draft.deadline, null);
});

