
import { z } from "zod";

export const groups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const components = {
  red_cells: "Packed red cells", platelets: "Platelets", plasma: "Plasma",
  whole_blood: "Whole blood", cryoprecipitate: "Cryoprecipitate",
};
export const group = z.enum(groups);
export const component = z.enum(Object.keys(components) as [keyof typeof components, ...(keyof typeof components)[]]);
export const language = z.enum(["en-IN", "hi-IN", "ml-IN"]);
export const source = z.enum(["typed", "voice", "forwarded", "upload", "demo"]);
export const unitCount = z.number().int().min(1).max(20);
export const uuid = z.uuid();
export const plan = z.enum(["community", "starter", "pro", "enterprise"]);
export type Plan = z.infer<typeof plan>;
export const cities = [
  "Kochi", "Bengaluru", "Mumbai", "New Delhi", "Thiruvananthapuram",
  "Chennai", "Hyderabad", "Pune", "Kolkata", "Ahmedabad", "Coimbatore", "Ernakulam",
] as const;
export const city = z.string().trim().min(2).max(80);

export const roles = ["attendant", "donor", "hospital", "blood_bank", "volunteer", "org_admin", "platform_admin"] as const;
export type Role = (typeof roles)[number];
export const roleLabels: Record<Role, string> = {
  attendant: "Patient attendant", donor: "Blood donor", hospital: "Hospital coordinator",
  blood_bank: "Blood bank coordinator", volunteer: "Volunteer coordinator",
  org_admin: "Organization administrator", platform_admin: "Platform administrator",
};
export const statuses = {
  awaiting_clinical: "Awaiting clinical verification", verified: "Clinically verified",
  checking_availability: "Checking availability", coordinating: "Coordinating donors",
  partial: "Partially fulfilled", fulfilled: "Fulfilled", cancelled: "Cancelled",
  expired: "Expired", rejected: "Rejected",
};
export type Status = keyof typeof statuses;
export const terminal: Status[] = ["fulfilled", "cancelled", "expired", "rejected"];
export const stockFreshnessMs = 6 * 60 * 60_000;
export const recruitable: Status[] = ["verified", "checking_availability", "coordinating", "partial"];
export const verificationFields = ["bloodGroup", "component", "units", "hospitalId", "deadline"] as const;

export const draftSchema = z.object({
  bloodGroup: group.nullable(), component: component.nullable(), units: unitCount.nullable(),
  hospitalId: uuid.nullable(), deadline: z.iso.datetime().nullable(),
});
export type Draft = z.infer<typeof draftSchema>;
export const blankDraft: Draft = { bloodGroup: null, component: null, units: null, hospitalId: null, deadline: null };
export const submission = z.object({
  bloodGroup: group, component, units: unitCount, hospitalId: uuid, deadline: z.iso.datetime(),
  language, source, urgency: z.enum(["unspecified", "urgent", "scheduled"]),
  confirmed: z.literal(true), forwardedAuthorized: z.boolean().default(false), acknowledgeDuplicate: z.boolean().default(false),
}).strict();
export type Submission = z.infer<typeof submission>;

export type Hospital = { id: string; name: string; city: string; contact: string | null; verified?: boolean; address?: string | null };
export type HospitalAliases = Hospital & { aliases: string[] };
export type Identity = { id: string; name: string; email: string; role: Role; orgId: string | null; contactVerified: boolean };
export type RequestRecord = {
  id: string; orgId: string; hospital: string; city: string;
  bloodGroup: z.infer<typeof group>; component: keyof typeof components; units: number; fulfilledUnits: number;
  deadline: string; language: z.infer<typeof language>; source: z.infer<typeof source>;
  urgency: Submission["urgency"]; status: Status; version: number; createdAt: string;
  updatedAt: string; confirmedAt: string; verifiedAt: string | null; contactVerified: boolean;
};
export type PublicRequest = Pick<RequestRecord, "hospital" | "city" | "status" | "updatedAt"> & {
  verified: boolean; bloodGroup: RequestRecord["bloodGroup"] | null;
  component: RequestRecord["component"] | null; units: number | null; remaining: number | null;
};

export function deadlineFromIst(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const shifted = new Date(local + ":00.000Z");
  if (!Number.isFinite(shifted.valueOf()) || shifted.toISOString().slice(0, 16) !== local) return null;
  return new Date(shifted.valueOf() - 330 * 60_000).toISOString();
}

export function istInput(value: string | null) {
  return value ? new Date(Date.parse(value) + 330 * 60_000).toISOString().slice(0, 16) : "";
}

export function dateLabel(value: string, locale = "en-IN") {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Kolkata", timeZoneName: "short",
  }).format(new Date(value));
}

export function validateDeadline(value: string, now = Date.now()) {
  const duration = Date.parse(value) - now;
  return Number.isFinite(duration) && duration > 0 && duration <= 30 * 86_400_000;
}

export function canTransition(from: Status, action: string) {
  if (terminal.includes(from)) return false;
  if (action === "cancel" || action === "expire") return true;
  if (action === "verify" || action === "reject" || action === "edit") return from === "awaiting_clinical";
  if (action === "check") return from === "verified";
  if (action === "invite" || action === "fulfill") return recruitable.includes(from);
  return false;
}

export function hasEntitlement(current: Plan, expires: string | null, now = Date.now()) {
  return (current === "pro" || current === "enterprise") && (!expires || Date.parse(expires) > now);
}

