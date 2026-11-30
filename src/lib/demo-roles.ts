export const demoRoles = {
  requester: { label: "Requester", realAccess: "/signin?mode=requester" },
  donor: { label: "Donor", realAccess: "/signin?mode=donor" },
  staff: { label: "Hospital or blood centre", realAccess: "/signin?next=institution" },
  admin: { label: "Administrator", realAccess: "/signin?next=platform" },
} as const;

export type DemoRole = keyof typeof demoRoles;

export function getDemoRole(value: unknown): DemoRole | undefined {
  if (typeof value === "string" && Object.hasOwn(demoRoles, value)) return value as DemoRole;
}
