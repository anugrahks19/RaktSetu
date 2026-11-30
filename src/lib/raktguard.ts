
import { z } from "zod";
import { blankDraft, deadlineFromIst, draftSchema, istInput, unitCount, validateDeadline, type Draft, type HospitalAliases } from "./domain";

type Field = keyof Draft;
export type Issue = { field: Field; kind: "missing" | "conflict" | "invalid" | "expired" };
export const sampleTranscript = "Ente achanu B positive blood randu unit venam. Anvaya Hospitalil aanu. Naale ravile surgery.";
export const conflictTranscript = "B negative aanu. Sorry, B positive. Two units at Anvaya Hospital.";

const quantities: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
  onnu: 1, oru: 1, randu: 2, moonu: 3, naalu: 4, anchu: 5,
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5,
  "ഒരു": 1, "രണ്ട്": 2, "മൂന്ന്": 3, "നാല്": 4, "അഞ്ച്": 5,
};
const quantityWord = "(?:\\d+|" + Object.keys(quantities).join("|") + "|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|hundreds|thousand|half)";
const quantityPrefix = new RegExp("(?<![\\p{L}\\p{M}\\d])" + quantityWord + "(?:\\s+(?:(?:or|to|and|ya|या|അല്ലെങ്കിൽ)\\s+)?|\\s*[-/–—]\\s*)$", "u");
const approximateQuantity = /\b(?:about|around|approximately|at least|at most|up to|more than|less than|minimum|maximum)\s+$/u;

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[०-९]/g, (n) => String(n.charCodeAt(0) - 0x966))
    .replace(/[൦-൯]/g, (n) => String(n.charCodeAt(0) - 0xd66))
    .replace(/എ\s*ബി|ए\s*बी|a\s+b(?=\s*(?:positive|negative|[+-]))/gu, "ab")
    .replace(/എ ബി|एबी/gu, "ab").replace(/बी|ബി/gu, "b")
    .replace(/ओ|ഓ/gu, "o").replace(/(?<!\p{L})(?:ए|എ)(?!\p{L})/gu, "a")
    .replace(/पॉज़िटिव|पॉजिटिव|पॉसिटिव|पोजिटिव|പോസിറ്റീവ്|പോസിറ്റിവ്/gu, "positive")
    .replace(/नेगेटिव|निगेटिव|നെഗറ്റീവ്|നെഗറ്റിവ്/gu, "negative")
    .replace(/−/gu, "-")
    .replace(/(?<![\p{L}\d])(ab|a|b|o)[‐‑-](?=(?:positive|negative|plus|minus)\b)/gu, "$1 ")
    .replace(/(?<![\p{L}\d])(ab|a|b|o)\s*([+-])ve\b/gu, "$1$2");
}

const medicalComponents = [
  ["red_cells", /(?:\b(?:prbc|(?:packed )?red (?:blood )?cells?)\b|पैक्ड रेड|പാക്ക്ഡ് റെഡ്)/u],
  ["platelets", /(?:\bplatelets?\b|प्लेटलेट|പ്ലേറ്റ്ലെറ്റ്|പ്ലേറ്റ്‌ലെറ്റ്)/u],
  ["plasma", /(?:\b(?:plasma|ffp)\b|प्लाज़्मा|प्लाज्मा|പ്ലാസ്മ)/u],
  ["whole_blood", /(?:\bwhole blood\b|संपूर्ण रक्त|മുഴുവൻ രക്തം)/u],
  ["cryoprecipitate", /\b(?:cryo|cryoprecipitate)\b/u],
] as const;
const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function isNegated(text: string, start: number, length: number) {
  const before = text.slice(Math.max(0, start - 38), start);
  const after = text.slice(start + length, start + length + 30);
  return /(?:\b(?:no|not|without|avoid|wrong)|नहीं|അല്ല)\s+(?:(?:any|the|a|need|use)\s+){0,2}$/u.test(before)
    || /^\s+(?:(?:is|are|was|were)\s+)?(?:not\s+(?:needed|required|correct)|नहीं|नही|വേണ്ട|അല്ല)/u.test(after);
}

const hospitalWords = String.raw`((?:(?!(?:at|in|to)\b)[\p{L}][\p{L}\p{M}\d&'’.-]*\s+){1,8}?(?:hospital|medical cent(?:er|re)|blood cent(?:er|re)))\b`;

export function reportedHospital(text: string, standalone = false) {
  const candidates = [...text.matchAll(new RegExp(String.raw`\b(?:at|in|to|for)\s+` + hospitalWords, "giu"))];
  const direct = standalone && !candidates.length ? new RegExp("^\\s*" + hospitalWords, "iu").exec(text) : null;
  if (direct) candidates.push(direct);
  if (!candidates.length) return null;
  if (candidates.length !== 1 || /\b(?:sorry|correction|instead)\b/iu.test(text)) return "";
  const [clause, name] = candidates[0];
  if (/\bor\b/iu.test(name) || isNegated(text.toLowerCase(), candidates[0].index, clause.length)) return "";
  const suffix = text.slice(candidates[0].index + clause.length);
  const locality = /^\s*,?\s*([\p{Lu}][\p{L}\p{M}'’-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’-]*)?)(?=\s+(?:within|by|before|at|today|tomorrow)\b|[.!?]?\s*$)/u.exec(suffix)?.[1];
  return locality ? name + ", " + locality : name;
}

const spokenClock = String.raw`(?<hour>\d{1,2})(?:[:](?<minute>\d{2}))?(?:\s*(?<meridian>[ap]\.?m\.?)(?!\p{L}))?`;
const spokenDay = String.raw`(?<day>today|tomorrow)`;
const clockBeforeDay = new RegExp(String.raw`(?<![\p{L}\d.:/+%-])` + spokenClock + String.raw`\s+` + spokenDay + String.raw`\b`, "gu");
const dayBeforeClock = new RegExp(String.raw`\b` + spokenDay + String.raw`\s+(?:(?:at|by|before|within)\s+)?` + spokenClock + String.raw`(?![\p{L}\d.:/+%-])`, "gu");
const prepositionalClock = new RegExp(String.raw`\b(?:before|by|until|till|at|within)\s+` + spokenClock + String.raw`(?![\p{L}\d.:/+%-])`, "gu");
const durationWords: Record<string, number> = {
  ...quantities, half: 0.5, "half an": 0.5, "half a": 0.5, a: 1, an: 1, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
};
const relativeDuration = /\b(?:within|in|before)\s+(?<amount>\d+|half(?:\s+an?)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(?<unit>hours?|hrs?|minutes?|mins?)\b/gu;
const otherClockZone = /\b(?:utc|gmt|est|edt|cst|cdt|mst|mdt|pst|pdt|bst|cet|cest|eastern time|pacific time|local time)\b/u;

function isUncertainWindow(text: string, index: number, length: number) {
  const before = text.slice(Math.max(0, index - 42), index);
  const after = text.slice(index + length, index + length + 42);
  const alternative = /(?<![\p{L}\d])\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s*(?:\bor\b|\bto\b|[–-])\s*$/u.test(before) ||
    /^\s*(?:or|to)\s+\d{1,2}\b/u.test(after);
  return alternative || /\b(?:today|tomorrow)\s*(?:or|\/)\s*(?:today|tomorrow)\b/u.test(text) ||
    /(?:\b(?:not|after|from|between|around|about|maybe|approximately|at least|at most|more than|less than))\s+(?:(?:at|by|before|within|in)\s+)?$/u.test(before) ||
    /^\s*[+-]\d{2}:?\d{2}\b/u.test(after) || otherClockZone.test(before + " " + after);
}

function spokenDeadlines(text: string, now: number) {
  const matches = [...text.matchAll(clockBeforeDay), ...text.matchAll(dayBeforeClock)];
  const values: string[] = [];
  let uncertain = false;
  const coveredRanges: Array<[number, number]> = [];
  for (const entry of matches) {
    coveredRanges.push([entry.index, entry.index + entry[0].length]);
    const { hour: hourText, minute, meridian, day } = entry.groups!;
    if (!minute && !meridian) continue;
    if (isUncertainWindow(text, entry.index, entry[0].length)) {
      uncertain = true;
      continue;
    }
    let hour = Number(hourText);
    if (meridian && (hour < 1 || hour > 12)) {
      values.push("");
      continue;
    }
    if (meridian) hour = hour % 12 + (meridian.startsWith("p") ? 12 : 0);
    const date = istInput(new Date(now + (day === "tomorrow" ? 86_400_000 : 0)).toISOString()).slice(0, 10);
    values.push(deadlineFromIst(date + "T" + String(hour).padStart(2, "0") + ":" + (minute ?? "00")) ?? "");
  }

  for (const entry of text.matchAll(prepositionalClock)) {
    const start = entry.index;
    const end = start + entry[0].length;
    if (coveredRanges.some(([s, e]) => start < e && end > s)) continue;
    const { hour: hourText, minute, meridian } = entry.groups!;
    if (!minute && !meridian) continue;
    if (isUncertainWindow(text, start, entry[0].length)) {
      uncertain = true;
      continue;
    }
    let hour = Number(hourText);
    if (meridian && (hour < 1 || hour > 12)) {
      values.push("");
      continue;
    }
    if (meridian) hour = hour % 12 + (meridian.startsWith("p") ? 12 : 0);
    if (hour > 23 || Number(minute ?? 0) > 59) {
      values.push("");
      continue;
    }
    const todayIst = istInput(new Date(now).toISOString()).slice(0, 10);
    let candidate = deadlineFromIst(todayIst + "T" + String(hour).padStart(2, "0") + ":" + (minute ?? "00")) ?? "";
    if (candidate && Date.parse(candidate) <= now) {
      const tomorrowIst = istInput(new Date(now + 86_400_000).toISOString()).slice(0, 10);
      candidate = deadlineFromIst(tomorrowIst + "T" + String(hour).padStart(2, "0") + ":" + (minute ?? "00")) ?? "";
    }
    if (candidate) values.push(candidate);
  }

  for (const entry of text.matchAll(relativeDuration)) {
    if (isUncertainWindow(text, entry.index, entry[0].length)) {
      uncertain = true;
      continue;
    }
    const { amount: rawAmount, unit } = entry.groups!;
    const amount = durationWords[rawAmount] ?? (/^\d+$/.test(rawAmount) ? Number(rawAmount) : Number.NaN);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const ms = unit.startsWith("h") ? amount * 3_600_000 : amount * 60_000;
    if (ms > 30 * 86_400_000) continue;
    const target = new Date(Math.ceil((now + ms) / 60_000) * 60_000);
    values.push(target.toISOString());
  }

  return { values, uncertain };
}

function reportedUrgency(normalized: string): "urgent" | "scheduled" | null {
  const urgentMatches = [...normalized.matchAll(/(?:\b(?:urgent(?:ly)?|emergency|asap|immediately|critical|stat|sos|right away|life[- ]?threatening)\b|तुरंत|अर्जेंट|आपात|അടിയന്തര)/gu)]
    .filter(match => !isNegated(normalized, match.index, match[0].length));
  const scheduledMatches = [...normalized.matchAll(/\b(?:scheduled|planned|elective|routine)\b/gu)]
    .filter(match => !isNegated(normalized, match.index, match[0].length));
  if (urgentMatches.length > 0 && scheduledMatches.length === 0) return "urgent";
  if (scheduledMatches.length > 0 && urgentMatches.length === 0) return "scheduled";
  return null;
}

function namedDeadlines(text: string) {
  return [...text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\s+(\d{4})(?:\s*,)?\s+(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:ist|indian standard time)\b/gu)]
    .map(([, day, name, year, hourText, minute, meridian]) => {
      const index = months.findIndex(month => month === name || month.slice(0, 3) === name);
      let hour = Number(hourText);
      if (index < 0 || (!minute && !meridian) || (meridian && (hour < 1 || hour > 12))) return "";
      if (meridian) hour = hour % 12 + (meridian.startsWith("p") ? 12 : 0);
      const two = (value: number | string) => String(value).padStart(2, "0");
      return deadlineFromIst(year + "-" + two(index + 1) + "-" + two(day) + "T" + two(hour) + ":" + (minute ?? "00")) ?? "";
    });
}

export function raktGuard(text: string, hospitals: HospitalAliases[], previous: Draft = blankDraft, priorIssues: Issue[] = [], focus?: Field) {
  const now = Date.now();
  const normalized = normalize(text);
  const signIsPositive = (sign: string) => ["+", "positive", "plus"].includes(sign);
  const groupMatches = [...normalized.matchAll(/(?<![\p{L}\d])(ab|a|b|o)\s*(positive|negative|plus|minus|[+-])(?![\p{L}\d])(?:\s*(positive|negative|plus|minus|[+-])(?![\p{L}\d]))?/gu)];
  const phoneticB = [...normalized.matchAll(/(?<![\p{L}\d])bee?\s+(positive|negative|plus|minus)\b(?:\s*(plus|minus|[+-])(?![\p{L}\d]))?/gu)]
    .filter(match => !/\b(?:a|ay)\s+$/u.test(normalized.slice(0, match.index))
      && (Boolean(match[2]) || focus === "bloodGroup" && normalized.trim().replace(/[.!?]$/u, "") === match[0]));
  const matchingSigns = [...groupMatches.map(match => ({ match, code: match[1], sign: match[2], repeated: match[3] })),
    ...phoneticB.map(match => ({ match, code: "b", sign: match[1], repeated: match[2] }))];
  const groupHits = matchingSigns.map(({ code, sign }) => code.toUpperCase() + (signIsPositive(sign) ? "+" : "-"));
  const phoneticAb = [...normalized.matchAll(/(?<![\p{L}\d])(?:a\s+bee?|ay\s+bee)\s+(positive|negative)\b/gu)];
  const ambiguousPolarity = /(?<!\p{L})(?:positive|plus)\s*(?:or|\/|ya|या)\s*(?:negative|minus)(?!\p{L})|(?<!\p{L})(?:negative|minus)\s*(?:or|\/|ya|या)\s*(?:positive|plus)(?!\p{L})/u.test(normalized);
  const possibleAb = phoneticAb[0];
  const bloodGroupSuggestion: Draft["bloodGroup"] = phoneticAb.length === 1 && !groupMatches.length && !ambiguousPolarity &&
    !isNegated(normalized, possibleAb.index, possibleAb[0].length) && !/\b(?:sorry|correction|instead|or|maybe)\b/u.test(normalized)
    ? (possibleAb[1] === "positive" ? "AB+" : "AB-")
    : null;
  const ambiguousGroup = phoneticAb.length > 0
    || /(?<![\p{L}\d])(?:0|zero|ay|bee|oh|aybee)\s*(?:positive|negative|[+-])/gu.test(normalized)
    || ambiguousPolarity
    || /(?<!\p{L})(?:ab|a|b|o)\s+(?:postive|positve|negitive|negetive)(?!\p{L})/u.test(normalized)
    || (focus !== "bloodGroup" && /(?<!\p{L})(?:a|b|ab|o)\s+(?:group|blood)\b/u.test(normalized))
    || (focus === "bloodGroup" && /^(?:ab|a|b|o|positive|negative)$/u.test(normalized.trim()))
    || matchingSigns.some(({ match, sign, repeated }) => isNegated(normalized, match.index, match[0].length)
      || Boolean(repeated && signIsPositive(sign) !== signIsPositive(repeated)));
  const hits = [...normalized.matchAll(/(?<![\p{L}\d.,])(-?\d+(?:[.,]\d+)?|[\p{L}\p{M}]+)\s*(?:units?\b|यूनिट|युनिट|യൂണിറ്റ്)/gu)];
  const ambiguousUnits = hits.some(hit => {
    const prefix = normalized.slice(Math.max(0, hit.index - 55), hit.index);
    return isNegated(normalized, hit.index, hit[0].length) || quantityPrefix.test(prefix) || approximateQuantity.test(prefix);
  });
  const units = hits.flatMap(([, value]) => {
    const quantity = quantities[value] ?? (/^-?\d+$/.test(value) ? Number(value) : /^-?\d/.test(value) ? Number.NaN : null);
    return quantity === null ? [] : [quantity];
  });
  if (focus === "units" && !units.length && /^(?:-?\d+(?:\.\d+)?|[\p{L}\p{M}]+)$/u.test(normalized.trim())) {
    const value = normalized.trim();
    if (Object.hasOwn(quantities, value) || /^-?\d/.test(value)) {
      units.push(quantities[value] ?? (/^-?\d+$/.test(value) ? Number(value) : Number.NaN));
    }
  }
  let negatedHospital = false;
  const reported = reportedHospital(text, focus === "hospitalId");
  const compact = (value: string) => normalize(value).replace(/[^\p{L}\p{M}\d]/gu, "");
  const [reportedName, reportedCity] = reported?.split(", ") ?? [];
  const namedHospitals = hospitals.filter((hospital) => [hospital.name, ...hospital.aliases].some((alias) => {
    const name = normalize(alias);
    if (!name) return false;
    if (reportedName && compact(reportedName) === compact(name)) return true;
    const shortName = name.replace(/\s+(?:hospital|medical cent(?:er|re)|blood cent(?:er|re))$/u, "");
    if (focus === "hospitalId" && shortName.length >= 3) {
      const reply = compact(text);
      const short = compact(shortName);
      if (reply === short || reply === short + compact(hospital.city)) return true;
    }
    const position = normalized.indexOf(name);
    if (position < 0 || /[\p{L}\p{M}\d]/u.test(normalized[position - 1] ?? "")) return false;
    const suffix = normalized.slice(position + name.length);
    if (/^[\p{L}\p{M}\d]/u.test(suffix) && !(name.endsWith(" hospital") && /^il\b/u.test(suffix))) return false;
    if (isNegated(normalized, position, name.length)) negatedHospital = true;
    return true;
  }));
  const matchingCity = reportedCity ? namedHospitals.filter(hospital => compact(hospital.city) === compact(reportedCity)) : [];
  const hospitalHits = (matchingCity.length > 0 ? matchingCity : namedHospitals).map(hospital => hospital.id);
  const times = [...normalized.matchAll(/\b\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(?::\d{2})?(?:z|\+05:30)\b/gu)]
    .map(([value]) => {
      const absolute = value.toUpperCase().replace(/(T\d{2}:\d{2})(?=Z|\+)/u, "$1:00");
      return z.iso.datetime({ offset: true }).safeParse(absolute).success ? new Date(absolute).toISOString() : "";
    });
  times.push(...namedDeadlines(normalized));
  const spoken = spokenDeadlines(normalized, now);
  times.push(...spoken.values);

  const componentsFound = medicalComponents.flatMap(([key, pattern]) =>
    [...normalized.matchAll(new RegExp(pattern.source, pattern.flags + "g"))].map(match => ({ key, match })),
  );
  const relativeDeadline = /(?:\b(?:tomorrow|yesterday|today|tonight|naale|nale)\b|നാളെ|ഇന്നലെ|ഇന്ന്|कल|आज)/u.test(normalized);
  const staleDeadline = /\b(?:yesterday|last night)\b|ഇന്നലെ/u.test(normalized);
  const ambiguous: Partial<Record<Field, boolean>> = {
    bloodGroup: ambiguousGroup, units: ambiguousUnits || (hits.length > 0 && units.length === 0), hospitalId: negatedHospital || focus === "hospitalId" && reported === "",
    component: componentsFound.some(({ match }) => isNegated(normalized, match.index, match[0].length)),
    deadline: spoken.uncertain || staleDeadline && times.length > 0,
  };
  const candidates: Record<Field, unknown[]> = {
    bloodGroup: groupHits, component: componentsFound.map(({ key }) => key),
    units, hospitalId: hospitalHits, deadline: times,
  };
  const draft = { ...previous };
  const issues: Issue[] = [];
  for (const field of Object.keys(candidates) as Field[]) {
    const values = [...new Set(candidates[field])];
    const old = priorIssues.find((issue) => issue.field === field);
    if (ambiguous[field] || values.length > 1) {
      Object.assign(draft, { [field]: null });
      issues.push({ field, kind: "conflict" });
    } else if (values.length === 1) {
      const value = values[0];
      const valid = draftSchema.shape[field].safeParse(value).success;
      if (!valid || field === "units" && !unitCount.safeParse(value).success) {
        Object.assign(draft, { [field]: null });
        issues.push({ field, kind: "invalid" });
      } else if (field === "deadline" && !validateDeadline(String(value), now)) {
        draft.deadline = null;
        issues.push({ field, kind: Date.parse(String(value)) <= now ? "expired" : "invalid" });
      } else if (draft[field] !== null && draft[field] !== value && focus !== field) {
        Object.assign(draft, { [field]: null });
        issues.push({ field, kind: "conflict" });
      } else {
        Object.assign(draft, { [field]: value });
      }
    } else if (field === "deadline" && (staleDeadline || relativeDeadline || (draft.deadline && !validateDeadline(draft.deadline, now)))) {
      const expired = staleDeadline || (draft.deadline && Date.parse(draft.deadline) <= now);
      draft.deadline = null;
      issues.push({ field, kind: expired ? "expired" : "missing" });
    } else if (draft[field] === null) {
      issues.push(old ?? { field, kind: "missing" });
    }
  }
  return { draft, issues, relativeDeadline: relativeDeadline && !draft.deadline, bloodGroupSuggestion, urgency: reportedUrgency(normalized) };
}
