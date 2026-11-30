import { z } from "zod";
import { blankDraft, component, deadlineFromIst, group, istInput, unitCount, validateDeadline, type Draft, type HospitalAliases } from "../lib/domain";
import { raktGuard, reportedHospital, type Issue } from "../lib/raktguard";
import { resolveHospitalToOrganization, searchHospitals, type HospitalCandidate } from "./hospital-search";

export const llmExtractorAvailable = () => Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GROQ_API_KEY?.trim());

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-flash-latest"];
const GROQ_MODELS = ["qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"];

const llmPayloadSchema = z.object({
  bloodGroup: z.string().nullable().optional(),
  component: z.string().nullable().optional(),
  units: z.number().nullable().optional(),
  deadlineIst: z.string().nullable().optional(),
  urgency: z.enum(["urgent", "scheduled", "unspecified"]).nullable().optional(),
  hospitalQuery: z.string().trim().max(150).nullable().optional(),
  hospitalCity: z.string().trim().max(80).nullable().optional(),
  officialHospitalName: z.string().trim().max(120).nullable().optional(),
  hospitalAddress: z.string().trim().max(300).nullable().optional(),
  hospitalLatitude: z.number().min(-90).max(90).nullable().optional(),
  hospitalLongitude: z.number().min(-180).max(180).nullable().optional(),
});

type LlmExtracted = z.infer<typeof llmPayloadSchema> & { provider: "gemini" | "groq" };

function parseJsonObject(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function buildPrompt(text: string, focus?: keyof Draft, nowIso = new Date().toISOString()) {
  const nowIst = istInput(nowIso);
  return [
    "You extract blood requisition details from Indian English, Hindi, or Malayalam (including Manglish/Hinglish) text.",
    `Current IST datetime: ${nowIst} (format YYYY-MM-DDTHH:mm).`,
    focus ? `The user was specifically asked for the "${focus}" field.` : "",
    "Rules:",
    "- Do NOT guess if something is negated, contradictory, or ambiguous (return null for that field).",
    "- bloodGroup must be one of: A+, A-, B+, B-, AB+, AB-, O+, O-, or null.",
    "- component must be one of: red_cells, platelets, plasma, whole_blood, cryoprecipitate, or null.",
    "- units must be an integer 1..20 or null.",
    "- deadlineIst must be an explicit future IST datetime formatted YYYY-MM-DDTHH:mm (convert 'before 8 pm', 'by 9:30', 'within 2 hours', 'in 30 minutes', 'today 8 pm', 'tomorrow 9 am' relative to Current IST datetime; if only 'tomorrow' or 'morning' with no clock time or duration, return null).",
    "- urgency must be 'urgent' (if user says urgent, emergency, ASAP, immediately, critical, STAT, right away), 'scheduled' (if planned/elective/routine), or 'unspecified'.",
    "- hospitalQuery: extract any hospital, medical centre, clinic, or blood bank name mentioned (even abbreviations like KIMS, AIIMS, Aster, CMC, Rajagiri). Return null if none.",
    "- If Google Search is available, verify the hospital in India and fill officialHospitalName, hospitalCity, hospitalAddress, hospitalLatitude, hospitalLongitude (or null if uncertain).",
    "Return ONLY valid JSON with keys: bloodGroup, component, units, deadlineIst, urgency, hospitalQuery, hospitalCity, officialHospitalName, hospitalAddress, hospitalLatitude, hospitalLongitude.",
    `Input: ${JSON.stringify(text)}`,
  ].filter(Boolean).join("\n");
}

async function callGemini(prompt: string, signal?: AbortSignal): Promise<LlmExtracted | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
        }),
        signal: AbortSignal.any([AbortSignal.timeout(7000), ...(signal ? [signal] : [])]),
      });
      if (!response.ok) {
        if (response.status === 429 || response.status === 404) continue;
        return null;
      }
      const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const rawText = payload.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("\n") ?? "";
      const parsed = llmPayloadSchema.safeParse(parseJsonObject(rawText));
      if (parsed.success) return { ...parsed.data, provider: "gemini" };
    } catch {
      continue;
    }
  }
  return null;
}

async function callGroq(prompt: string, signal?: AbortSignal): Promise<LlmExtracted | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  for (const model of GROQ_MODELS) {
    for (const useJsonMode of [true, false]) {
      try {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: "system", content: "Extract structured JSON strictly following the schema. Never invent medical data." },
              { role: "user", content: prompt },
            ],
            ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
          }),
          signal: AbortSignal.any([AbortSignal.timeout(6000), ...(signal ? [signal] : [])]),
        });
        if (!response.ok) {
          if (response.status === 400 && useJsonMode) continue;
          if (response.status === 429 || response.status === 404 || response.status === 400) break;
          return null;
        }
        const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
        const rawText = payload.choices?.[0]?.message?.content ?? "";
        const parsed = llmPayloadSchema.safeParse(parseJsonObject(rawText));
        if (parsed.success) return { ...parsed.data, provider: "groq" };
        break;
      } catch {
        break;
      }
    }
  }
  return null;
}

function normalizeBloodGroup(raw: string | null | undefined) {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase()
    .replace(/\s+(POSITIVE|PLUS)$/u, "+")
    .replace(/\s+(NEGATIVE|MINUS)$/u, "-")
    .replace(/\s+/g, "");
  const parsed = group.safeParse(cleaned);
  return parsed.success ? parsed.data : null;
}

function normalizeComponent(raw: string | null | undefined) {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    prbc: "red_cells", packed_red_cells: "red_cells", packed_red_blood_cells: "red_cells",
    rbc: "red_cells", platelet: "platelets", ffp: "plasma", cryo: "cryoprecipitate",
  };
  const candidate = aliases[cleaned] ?? cleaned;
  const parsed = component.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function normalizeDeadlineIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const istMatch = /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})(?::\d{2})?(?:\s*(?:IST|\+05:?30))?$/i.exec(trimmed);
  if (istMatch) return deadlineFromIst(`${istMatch[1]}T${istMatch[2]}`);
  const parsed = z.iso.datetime({ offset: true }).safeParse(trimmed);
  return parsed.success ? new Date(parsed.data).toISOString() : null;
}

export type ExtractionResult = ReturnType<typeof raktGuard> & {
  hospitalHint: string | null;
  hospitalCandidates: HospitalCandidate[];
  matchedHospital?: HospitalAliases;
  urgency: "urgent" | "scheduled" | "unspecified" | null;
};

export async function extractWithProviders(
  text: string,
  directory: HospitalAliases[],
  previous: Draft = blankDraft,
  priorIssues: Issue[] = [],
  focus?: keyof Draft,
  options: { actorId?: string | null; signal?: AbortSignal } = {},
): Promise<ExtractionResult> {
  const base = raktGuard(text, directory, previous, priorIssues, focus);
  const llmEnabled = Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GROQ_API_KEY?.trim());
  const prompt = llmEnabled ? buildPrompt(text, focus) : "";
  const llm = llmEnabled
    ? (await callGemini(prompt, options.signal)) ?? (await callGroq(prompt, options.signal))
    : null;

  const nextDraft: Draft = { ...base.draft };
  const issueMap = new Map(base.issues.map(item => [item.field, item] as const));

  if (llm) {
    const safeToFill = (field: keyof Draft) => {
      const existingIssue = issueMap.get(field);
      return nextDraft[field] === null && (!existingIssue || existingIssue.kind === "missing");
    };
    if (safeToFill("bloodGroup") && llm.bloodGroup) {
      const parsed = normalizeBloodGroup(llm.bloodGroup);
      if (parsed) {
        nextDraft.bloodGroup = parsed;
        issueMap.delete("bloodGroup");
      }
    }
    if (safeToFill("component")) {
      const parsed = normalizeComponent(llm.component);
      if (parsed) {
        nextDraft.component = parsed;
        issueMap.delete("component");
      }
    }
    if (safeToFill("units") && llm.units !== null && llm.units !== undefined) {
      const parsed = unitCount.safeParse(llm.units);
      if (parsed.success) {
        nextDraft.units = parsed.data;
        issueMap.delete("units");
      }
    }
    if (safeToFill("deadline") && llm.deadlineIst) {
      const iso = normalizeDeadlineIso(llm.deadlineIst);
      if (iso && validateDeadline(iso)) {
        nextDraft.deadline = iso;
        issueMap.delete("deadline");
      }
    }
  }

  const fallbackMention = reportedHospital(text, focus === "hospitalId");
  const hospitalQuery = llm?.officialHospitalName || llm?.hospitalQuery || (fallbackMention && fallbackMention !== "" ? fallbackMention : null);
  const cityHint = llm?.hospitalCity ?? null;
  let hospitalCandidates: HospitalCandidate[] = [];
  let matchedHospital: HospitalAliases | undefined;

  if (nextDraft.hospitalId === null && hospitalQuery && issueMap.get("hospitalId")?.kind !== "conflict") {
    hospitalCandidates = await searchHospitals(hospitalQuery, directory, {
      cityHint,
      allowExternal: llmEnabled,
      signal: options.signal,
    });

    if (
      hospitalCandidates.length === 0
      && llm?.provider === "gemini"
      && llm.officialHospitalName
      && llm.hospitalCity
      && llm.hospitalLatitude != null
      && llm.hospitalLongitude != null
    ) {
      const slug = llm.officialHospitalName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80);
      hospitalCandidates = [{
        externalId: `google:${slug}`,
        name: llm.officialHospitalName,
        city: llm.hospitalCity,
        address: llm.hospitalAddress ?? null,
        latitude: llm.hospitalLatitude,
        longitude: llm.hospitalLongitude,
        contact: null,
        source: "google",
        verified: false,
      }];
    }

    if (hospitalCandidates.length > 0 && (hospitalCandidates[0].source === "directory" || llmEnabled)) {
      try {
        matchedHospital = await resolveHospitalToOrganization(hospitalCandidates[0], options.actorId ?? null);
        nextDraft.hospitalId = matchedHospital.id;
        issueMap.delete("hospitalId");
        hospitalCandidates[0] = { ...hospitalCandidates[0], id: matchedHospital.id };
      } catch {
        // Keep candidate list so the user can choose manually if persistence fails.
      }
    }
  }

  const detectedUrgency = (llm?.urgency && llm.urgency !== "unspecified" ? llm.urgency : null) ?? base.urgency ?? null;

  return {
    draft: nextDraft,
    issues: [...issueMap.values()],
    relativeDeadline: base.relativeDeadline && !nextDraft.deadline,
    bloodGroupSuggestion: nextDraft.bloodGroup ? null : base.bloodGroupSuggestion,
    urgency: detectedUrgency,
    hospitalHint: hospitalQuery,
    hospitalCandidates,
    matchedHospital,
  };
}
