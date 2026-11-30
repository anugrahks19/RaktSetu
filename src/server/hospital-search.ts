import { z } from "zod";
import type { HospitalAliases } from "../lib/domain";
import { atomic, query } from "./db";

export type HospitalCandidate = {
  id?: string;
  externalId: string;
  name: string;
  city: string;
  address: string | null;
  latitude: number;
  longitude: number;
  contact: string | null;
  source: "directory" | "google" | "osm" | "custom";
  verified: boolean;
};

export const hospitalCandidateSchema = z.object({
  id: z.uuid().optional(),
  externalId: z.string().trim().min(3).max(200),
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().max(300).nullable().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  contact: z.string().trim().max(40).nullable().optional(),
  source: z.enum(["directory", "google", "osm", "custom"]),
  verified: z.boolean().optional(),
}).strict();

type NominatimItem = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
};

const MEDICAL_NAME = /\b(hospital|medical|clinic|institute|medcity|medicity|nursing home|blood bank|blood centre|blood center|aiims|kims|cmc|jipmer|nimhans|pgimer|apollo|aster|manipal|fortis|max|medanta|narayana|rajagiri|amrita|lakeshore|lisie|st\.?\s*john)/iu;
const GEMINI_SEARCH_MODELS = ["gemini-3.8-flash", "gemini-flash-latest", "gemini-flash-lite-latest"];

function normalizeText(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\d]+/gu, " ").trim();
}

export function matchDirectoryHospitals(queryText: string, directory: HospitalAliases[], cityHint?: string | null): HospitalCandidate[] {
  const tokens = normalizeText(queryText).split(/\s+/).filter(token => token.length >= 2);
  if (!tokens.length) return [];
  const cityNormalized = cityHint ? normalizeText(cityHint) : "";

  return directory
    .map(item => {
      const haystack = normalizeText([item.name, item.city, ...item.aliases].join(" "));
      const hits = tokens.filter(token => haystack.includes(token)).length;
      if (hits === 0) return null;
      const exact = [item.name, ...item.aliases].some(alias => normalizeText(alias) === normalizeText(queryText));
      const allTokens = hits === tokens.length;
      if (!exact && !allTokens && hits < Math.min(2, tokens.length)) return null;
      const cityMatch = cityNormalized && normalizeText(item.city).includes(cityNormalized) ? 2 : 0;
      const score = (exact ? 10 : allTokens ? 5 : hits) + cityMatch;
      return { item, score };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ item }) => ({
      id: item.id,
      externalId: "dir:" + item.id,
      name: item.name,
      city: item.city,
      address: null,
      latitude: 0,
      longitude: 0,
      contact: item.contact,
      source: "directory",
      verified: true,
    }));
}

function pickNominatimCity(item: NominatimItem) {
  const addr = item.address ?? {};
  return addr.city || addr.town || addr.suburb || addr.city_district || addr.state_district || addr.county || addr.village || addr.state || "India";
}

const NON_MEDICAL_PLACE = /\b(pay\s+and\s+park|parking|bus\s*stop|bus\s*stand|metro|railway|canteen|cafe|restaurant|hotel|hostel|mess|gate|atm|bank|quarter|pharmacy|chemist|store)\b/iu;
const NON_MEDICAL_TYPES = new Set(["parking", "bus_stop", "fuel", "restaurant", "cafe", "atm", "bank", "fast_food", "pharmacy", "apartments", "hotel"]);

function isMedicalResult(item: NominatimItem) {
  const label = item.name || item.display_name || "";
  if (NON_MEDICAL_TYPES.has(item.type ?? "") || NON_MEDICAL_PLACE.test(item.name ?? "")) return false;
  if (item.category === "healthcare") return true;
  if (item.category === "amenity" && ["hospital", "clinic", "doctors"].includes(item.type ?? "")) return true;
  return MEDICAL_NAME.test(label);
}

async function fetchNominatim(searchQuery: string, signal?: AbortSignal): Promise<HospitalCandidate[]> {
  const url = "https://nominatim.openstreetmap.org/search?q=" + encodeURIComponent(searchQuery)
    + "&countrycodes=in&format=jsonv2&addressdetails=1&limit=8";
  const response = await fetch(url, {
    headers: { "User-Agent": "RaktSetu/0.1 (blood-request-coordination)" },
    signal: AbortSignal.any([AbortSignal.timeout(4500), ...(signal ? [signal] : [])]),
  });
  if (!response.ok) return [];
  const rows = await response.json() as NominatimItem[];
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(item => item.lat && item.lon && isMedicalResult(item))
    .map((item): HospitalCandidate => {
      const display = item.display_name ?? "";
      const name = (item.name?.trim() || display.split(",")[0]?.trim() || searchQuery).slice(0, 120);
      const externalId = item.osm_type && item.osm_id
        ? `osm:${item.osm_type}:${item.osm_id}`
        : `osm:place:${item.place_id ?? normalizeText(name).replace(/\s+/g, "-")}`;
      return {
        externalId,
        name,
        city: pickNominatimCity(item).slice(0, 80),
        address: display ? display.slice(0, 300) : null,
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        contact: null,
        source: "osm",
        verified: false,
      };
    })
    .filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
}

export async function searchNominatimHospitals(queryText: string, cityHint?: string | null, signal?: AbortSignal): Promise<HospitalCandidate[]> {
  const trimmed = queryText.trim();
  if (trimmed.length < 2) return [];
  const attempts = [
    cityHint ? `${trimmed} ${cityHint}` : "",
    trimmed,
    /\bhospital\b/iu.test(trimmed) ? "" : `${trimmed} hospital`,
  ].filter(Boolean);

  const seen = new Set<string>();
  const collected: HospitalCandidate[] = [];
  for (const attempt of attempts) {
    try {
      const results = await fetchNominatim(attempt, signal);
      for (const candidate of results) {
        if (!seen.has(candidate.externalId)) {
          seen.add(candidate.externalId);
          collected.push(candidate);
        }
      }
      if (collected.length >= 3) break;
    } catch {
      // Best-effort lookup; continue to fallback attempt.
    }
  }
  return collected.slice(0, 5);
}

const googleHospitalResponse = z.object({
  candidates: z.array(z.object({
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(80),
    address: z.string().trim().max(300).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
  })).max(5),
});

function extractJsonObject(raw: string) {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

export async function searchHospitalsWithGeminiGrounding(queryText: string, cityHint?: string | null, signal?: AbortSignal): Promise<HospitalCandidate[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || queryText.trim().length < 2) return [];

  const prompt = [
    "Find real hospitals or blood centres in India matching this query using Google Search.",
    `Query: "${queryText.trim()}"${cityHint ? `, City/Region hint: "${cityHint.trim()}"` : ""}`,
    "Return ONLY valid JSON with shape:",
    '{"candidates":[{"name":"Official hospital name","city":"City or district","address":"Short street/locality address","latitude":number_or_null,"longitude":number_or_null,"phone":string_or_null}]}',
    "If no real Indian hospital matches, return {\"candidates\":[]}. Never invent hospitals.",
  ].join("\n");

  for (const model of GEMINI_SEARCH_MODELS) {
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
        return [];
      }
      const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const text = payload.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("\n") ?? "";
      const parsed = googleHospitalResponse.safeParse(extractJsonObject(text));
      if (!parsed.success) return [];

      const resolved: HospitalCandidate[] = [];
      for (const item of parsed.data.candidates) {
        let lat = item.latitude ?? null;
        let lon = item.longitude ?? null;
        let address = item.address ?? null;
        if (lat === null || lon === null) {
          const geocoded = await searchNominatimHospitals(item.name, item.city, signal);
          if (geocoded[0]) {
            lat = geocoded[0].latitude;
            lon = geocoded[0].longitude;
            address = address ?? geocoded[0].address;
          }
        }
        if (lat === null || lon === null) continue;
        const slug = normalizeText(`${item.name} ${item.city}`).replace(/\s+/g, "-").slice(0, 120);
        resolved.push({
          externalId: `google:${slug}`,
          name: item.name,
          city: item.city,
          address,
          latitude: lat,
          longitude: lon,
          contact: item.phone ?? null,
          source: "google",
          verified: false,
        });
      }
      return resolved;
    } catch {
      continue;
    }
  }
  return [];
}

export async function searchHospitals(
  queryText: string,
  directory: HospitalAliases[],
  options: { cityHint?: string | null; allowExternal?: boolean; signal?: AbortSignal } = {},
): Promise<HospitalCandidate[]> {
  const local = matchDirectoryHospitals(queryText, directory, options.cityHint);
  if (local.length >= 3 || options.allowExternal === false) return local;

  const [googleMatches, osmMatches] = await Promise.all([
    searchHospitalsWithGeminiGrounding(queryText, options.cityHint, options.signal),
    searchNominatimHospitals(queryText, options.cityHint, options.signal),
  ]);

  const seenNames = new Set(local.map(item => normalizeText(item.name)));
  const merged = [...local];
  for (const candidate of [...googleMatches, ...osmMatches]) {
    const key = normalizeText(candidate.name);
    if (!seenNames.has(key)) {
      seenNames.add(key);
      merged.push(candidate);
    }
  }
  return merged.slice(0, 6);
}

export async function resolveHospitalToOrganization(candidate: HospitalCandidate, actorId: string | null = null): Promise<HospitalAliases> {
  if (candidate.id) {
    const [existing] = await query<HospitalAliases>("select id,name,city,contact,aliases from organizations where id=$1 and active", [candidate.id]);
    if (existing) return existing;
  }

  return atomic(async () => {
    const [byExternal] = await query<HospitalAliases>(
      "select id,name,city,contact,aliases from organizations where external_id=$1",
      [candidate.externalId],
    );
    if (byExternal) return byExternal;

    const [byName] = await query<HospitalAliases>(
      "select id,name,city,contact,aliases from organizations where lower(name)=lower($1)",
      [candidate.name],
    );
    if (byName) return byName;

    const shortAlias = candidate.name.replace(/\s+(?:hospital|medical cent(?:er|re)|blood cent(?:er|re))$/iu, "").trim();
    const aliases = [...new Set([shortAlias].filter(v => v.length >= 3 && v.toLowerCase() !== candidate.name.toLowerCase()))];

    const [created] = await query<HospitalAliases>(
      `insert into organizations(name,city,latitude,longitude,contact,aliases,plan,outreach_enabled,external_id,address,verified)
       values($1,$2,$3,$4,$5,$6,'community',true,$7,$8,false)
       on conflict (name) do update set
         external_id = coalesce(organizations.external_id, excluded.external_id),
         address = coalesce(organizations.address, excluded.address)
       returning id,name,city,contact,aliases`,
      [candidate.name, candidate.city, candidate.latitude, candidate.longitude, candidate.contact, aliases, candidate.externalId, candidate.address],
    );
    if (candidate.latitude !== 0 || candidate.longitude !== 0) {
      await query(
        "insert into service_cities(name,latitude,longitude) values($1,$2,$3) on conflict (name) do nothing",
        [candidate.city, candidate.latitude, candidate.longitude],
      );
    }
    await query(
      "insert into audit_events(org_id,actor_id,action,detail) values($1,$2,'external_hospital_registered',$3)",
      [created.id, actorId, JSON.stringify({ source: candidate.source, externalId: candidate.externalId })],
    );
    return created;
  });
}
