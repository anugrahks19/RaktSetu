import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { uuid, type Identity, type Role } from "../lib/domain";
import { lockAccountEmail, lockActor, passwordHash, registration, sessionFor, digest } from "./auth";
import { atomic, query } from "./db";
import { assert } from "./errors";
import { connectedWorkspaceEnabled } from "./access";

const email = registration.shape.email;
const invitationCode = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const claimInput = registration.omit({ role: true }).extend({ code: invitationCode }).strict();
export const staffInvitationInput = z.object({
  email, orgId: uuid, role: z.enum(["hospital", "blood_bank", "org_admin"]),
}).strict();
export const institutionInput = z.object({
  name: z.string().trim().min(3).max(100),
  city: z.string().trim().min(2).max(80),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  aliases: z.array(z.string().trim().min(2).max(80)).max(10),
}).strict();

function requireAdmin(actor: Identity) {
  assert(connectedWorkspaceEnabled() && actor.role === "platform_admin", 403, "PLATFORM_ADMIN", "Platform administrator access is required.");
}

export async function createInstitution(actor: Identity, input: z.infer<typeof institutionInput>) {
  requireAdmin(actor);
  return atomic(async () => {
    await lockActor(actor);
    const [org] = await query<{ id: string }>(
      "insert into organizations(name,city,latitude,longitude,aliases) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
      [input.name, input.city, input.latitude, input.longitude, [...new Set(input.aliases)]],
    );
    assert(org, 409, "INSTITUTION_EXISTS", "An institution with that name already exists.");
    await query(
      "insert into service_cities(name,latitude,longitude) values($1,$2,$3) on conflict (name) do nothing",
      [input.city, input.latitude, input.longitude],
    );
    await query("insert into audit_events(org_id,actor_id,action) values($1,$2,'institution_created')", [org.id, actor.id]);
    return org;
  });
}

export async function inviteStaff(actor: Identity, input: z.infer<typeof staffInvitationInput>) {
  requireAdmin(actor);
  const code = randomBytes(32).toString("base64url");
  return atomic(async () => {
    await lockActor(actor);
    await lockAccountEmail(input.email);
    const [org] = await query("select id from organizations where id=$1 and active for share", [input.orgId]);
    assert(org, 422, "INSTITUTION_INACTIVE", "Choose an active institution.");
    const [account] = await query("select id from users where email=$1", [input.email]);
    assert(!account, 409, "ACCOUNT_EXISTS", "Use a staff email without an existing account.");
    await query("delete from account_invitations where email=$1", [input.email]);
    const [invite] = await query<{ expiresAt: string }>(
      'insert into account_invitations(digest,email,role,org_id,issued_by,expires_at) values($1,$2,$3,$4,$5,now()+interval \'24 hours\') returning expires_at as "expiresAt"',
      [digest(code), input.email, input.role, input.orgId, actor.id],
    );
    await query("insert into audit_events(org_id,actor_id,action,detail) values($1,$2,'staff_invited',jsonb_build_object('role',$3::text))", [input.orgId, actor.id, input.role]);
    return { code, expiresAt: invite.expiresAt };
  });
}

function isBootstrap(email: string, code: string) {
  const configuredEmail = process.env.RAKTSETU_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const configuredDigest = process.env.RAKTSETU_BOOTSTRAP_ADMIN_CODE_HASH ?? "";
  return email === configuredEmail && /^[0-9a-f]{64}$/.test(configuredDigest)
    && timingSafeEqual(Buffer.from(configuredDigest, "hex"), Buffer.from(digest(code), "hex"));
}

export async function claimAccount(input: z.infer<typeof claimInput>) {
  assert(connectedWorkspaceEnabled(), 404, "ROUTE", "This page is unavailable.");
  const password = await passwordHash(input.password);
  return atomic(async () => {
    await lockAccountEmail(input.email);
    const bootstrap = isBootstrap(input.email, input.code);
    let accountRole: { role: Role; org_id: string | null } | undefined;
    if (bootstrap) {
      await query("select pg_advisory_xact_lock(623541559)");
      const [existing] = await query("select 1 from users where role='platform_admin' and email <> 'admin.raktsetu@gmail.com' limit 1");
      if (!existing) accountRole = { role: "platform_admin", org_id: null };
    } else {
      [accountRole] = await query<{ role: Role; org_id: string | null }>(`delete from account_invitations
        where digest=$1 and email=$2 and expires_at>clock_timestamp() and exists (
          select 1 from organizations where id=org_id and active for share
        ) returning role,org_id`, [digest(input.code), input.email]);
    }
    assert(accountRole, 422, "INVITATION_INVALID", "This invitation is invalid or expired. Ask your administrator for a new one.");
    const [user] = await query<{ id: string }>(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
      [input.email, input.name, password, accountRole.role, accountRole.org_id],
    );
    assert(user, 409, "ACCOUNT_EXISTS", "An account already uses this email.");
    await query("insert into audit_events(org_id,actor_id,action) values($1,$2,'invitation_claimed')", [accountRole.org_id, user.id]);
    return { token: await sessionFor(user.id), role: accountRole.role };
  });
}
