
import { createHash, randomBytes, scrypt as callbackScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { plan, type Identity, type Role } from "../lib/domain";
import { trainingAccounts } from "../lib/demo-accounts";
import { atomic, query } from "./db";
import { seedConnectedTrainingShowcase } from "./training-seed";
import { assert } from "./errors";
import { connectedWorkspaceEnabled } from "./access";

const scrypt = promisify(callbackScrypt);
export const cookieName = "raktsetu_session";
export const sessionSeconds = 8 * 60 * 60;
const identityColumns = 'u.id,u.name,u.email,u.role,u.org_id as "orgId",u.contact_verified as "contactVerified"';
const demoDomain = "@raktsetu-demo.invalid";
const sessionsByIdentity = new WeakMap<Identity, string>();
export const credentials = z.object({
  email: z.email().trim().max(150).toLowerCase(),
  password: z.string().min(12).max(128),
}).strict();
export const registration = credentials.extend({
  name: z.string().trim().min(2).max(70),
  role: z.enum(["attendant", "donor"]),
});

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function lockAccountEmail(email: string) {
  return query("select pg_advisory_xact_lock(hashtextextended($1,623541558))", [email]);
}

export async function passwordHash(password: string, salt = randomBytes(16).toString("hex")) {
  return salt + "." + ((await scrypt(password, salt, 64)) as Buffer).toString("hex");
}
const dummyPassword = "a".repeat(32) + "." + "0".repeat(128);

export async function throttle(key: string, limit: number, seconds: number) {
  const bucket = Math.floor(Date.now() / (seconds * 1000));
  const [row] = await query<{ hits: number }>(
    'insert into rate_buckets(key,bucket,hits,expires_at) values($1,$2,1,to_timestamp($3)) on conflict(key,bucket) do update set hits=rate_buckets.hits+1 returning hits',
    [digest(key), bucket, (bucket + 2) * seconds],
  );
  assert(row.hits <= limit, 429, "RATE_LIMIT", "Too many attempts. Please wait and try again.");
}

async function ensureTrainingAccount(email: string, password: string) {
  const account = trainingAccounts.find(entry => entry.email === email);
  if (!account) return null;
  const matches = timingSafeEqual(
    Buffer.from(digest(password), "hex"),
    Buffer.from(digest(account.password), "hex"),
  );
  if (!matches) return null;

  const hash = await passwordHash(account.password);
  return atomic(async () => {
    await lockAccountEmail(account.email);
    let orgId: string | null = null;
    if (account.role === "hospital" || account.role === "blood_bank") {
      const [existingOrg] = await query<{ id: string }>("select id from organizations where name='Anvaya Hospital' limit 1");
      if (existingOrg) {
        orgId = existingOrg.id;
      } else {
        const [createdOrg] = await query<{ id: string }>(
          "insert into organizations(name,city,latitude,longitude,aliases,plan,verified,outreach_enabled) values('Anvaya Hospital','Kochi',9.96,76.29,array['anvaya','अन्वया','അൻവയ'],'pro',true,true) on conflict (name) do update set active=true returning id",
        );
        orgId = createdOrg.id;
      }
    }
    const [existingUser] = await query<{ id: string }>("select id from users where email=$1", [account.email]);
    let userId = existingUser?.id;
    if (!userId) {
      const [inserted] = await query<{ id: string }>(
        "insert into users(email,name,password,role,org_id) values($1,$2,$3,$4,$5) on conflict (email) do nothing returning id",
        [account.email, account.name, hash, account.role, orgId],
      );
      userId = inserted?.id ?? (await query<{ id: string }>("select id from users where email=$1", [account.email]))[0]?.id;
    }
    if (userId && account.role === "donor") {
      await query(
        "insert into donors(user_id,blood_group,components,city,radius,consent,available) values($1,'B+',array['red_cells','plasma'],'Kochi',25,true,true) on conflict do nothing",
        [userId],
      );
    }
    return userId ?? null;
  });
}

export async function signIn(email: string, password: string) {
  const isTrainingEmail = trainingAccounts.some(entry => entry.email === email);
  const [user] = await query<Identity & { hash: string }>(
    'select ' + identityColumns + ',u.password as hash from users u left join organizations o on o.id=u.org_id where u.email=$1 and u.active and (o.id is null or o.active)',
    [email],
  );
  if (!user) {
    const provisionedId = await ensureTrainingAccount(email, password);
    if (provisionedId) {
      await seedConnectedTrainingShowcase();
      return sessionFor(provisionedId);
    }
  }
  const canUsePassword = user && (!connectedWorkspaceEnabled() || user.role !== "attendant");
  const expected = canUsePassword ? user.hash : dummyPassword;
  const actual = await passwordHash(password, expected.split(".")[0]);
  assert(canUsePassword && timingSafeEqual(Buffer.from(expected), Buffer.from(actual)), 401, "CREDENTIALS", "The email or password is incorrect.");
  if (isTrainingEmail) await seedConnectedTrainingShowcase();
  return sessionFor(user.id);
}

export async function sessionFor(id: string) {
  const token = randomBytes(32).toString("base64url");
  await query("insert into sessions(digest,user_id,expires_at) values($1,$2,now()+interval '8 hours')", [digest(token), id]);
  return token;
}

export async function register(input: z.infer<typeof registration>) {
  assert(!connectedWorkspaceEnabled() || input.role === "donor", 422, "REQUESTER_OTP_ONLY", "Requesters sign in with a one-time code.");
  assert(!input.email.endsWith("@requester.raktsetu.invalid"), 422, "EMAIL_RESERVED", "Use a different email address.");
  assert(!input.email.toLowerCase().endsWith(demoDomain), 422, "DEMO_EMAIL_RESERVED", "Use a different sandbox email address.");
  assert(!trainingAccounts.some(entry => entry.email === input.email && entry.role !== "donor"), 409, "ACCOUNT_EXISTS", "An account already uses this email.");
  const password = await passwordHash(input.password);
  return atomic(async () => {
    if (connectedWorkspaceEnabled()) {
      await lockAccountEmail(input.email);
      const reserved = input.email === process.env.RAKTSETU_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
      const [invited] = await query("select 1 from account_invitations where email=$1 and expires_at>clock_timestamp() limit 1", [input.email]);
      assert(!reserved && !invited, 409, "ACCOUNT_INVITED", "Use your invitation to create an account for this email.");
    }
    const orgId = null;
    const [account] = await query<{ id: string }>(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
      [input.email, input.name, password, input.role, orgId],
    );
    assert(account, 409, "ACCOUNT_EXISTS", "An account already uses this email.");
    return sessionFor(account.id);
  });
}

export async function identity(token?: string) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = digest(token);
  const [user] = await query<Identity>(
    'select ' + identityColumns + ' from sessions s join users u on u.id=s.user_id left join organizations o on o.id=u.org_id where s.digest=$1 and s.expires_at>now() and u.active and (o.id is null or o.active)',
    [session],
  );
  if (user) {
    sessionsByIdentity.set(user, session);
    if (trainingAccounts.some(entry => entry.email === user.email)) {
      await seedConnectedTrainingShowcase();
    }
  }
  return user ?? null;
}

export async function signOut(token?: string) {
  if (token) await query("delete from sessions where digest=$1", [digest(token)]);
}

export async function lockActor(user: Identity, lockOrganizationForUpdate = false) {
  const session = sessionsByIdentity.get(user);
  assert(session, 401, "SIGN_IN", "Sign in to continue.");
  const [row] = await query<{ active: boolean; role: Role; org_id: string | null }>("select active,role,org_id from users where id=$1 for no key update", [user.id]);
  assert(row?.active && row.role === user.role && row.org_id === user.orgId, 403, "STAFF_CHANGED", "Your account permissions changed. Please sign in again.");
  if (row.org_id) {
    const [organization] = await query<{ active: boolean }>("select active from organizations where id=$1 " + (lockOrganizationForUpdate ? "for no key update" : "for share"), [row.org_id]);
    assert(organization?.active, 403, "ORGANIZATION_INACTIVE", "Your organization is inactive.");
  }
  const [current] = await query("select 1 from sessions where digest=$1 and user_id=$2 and expires_at>clock_timestamp() for share", [session, user.id]);
  assert(current, 401, "SIGN_IN", "Your session ended. Sign in to continue.");
}

export async function eraseAccount(user: Identity) {
  assert((user.role === "attendant" || user.role === "donor") && !user.email.endsWith(demoDomain), 403, "ACCOUNT_DELETE_FORBIDDEN", "Shared demo and staff accounts cannot be deleted here.");
  return atomic(async () => {
    await lockActor(user);
    if (user.role === "donor") await query("select pg_advisory_xact_lock(623541557)");
    const active = await query("select id from requests where owner_id=$1 and deadline>clock_timestamp() and status not in ('fulfilled','cancelled','expired','rejected') limit 1", [user.id]);
    assert(!active.length, 409, "ACTIVE_REQUEST", "Close your active requests before deleting your account.");
    await query("update share_links set revoked_at=now() where request_id in (select id from requests where owner_id=$1) and revoked_at is null", [user.id]);
    await query("update invitations set state='withdrawn',updated_at=now() where donor_id=$1 and state in ('invited','interested','accepted','scheduled')", [user.id]);
    await query("update outbox set state='closed' where invitation_id in (select id from invitations where donor_id=$1) and state='pending'", [user.id]);
    await query("delete from donors where user_id=$1", [user.id]);
    await query("delete from volunteer_interest where user_id=$1", [user.id]);
    await query("update users set email=id::text || '@deleted.invalid',name='Deleted account',password=$2,active=false,deleted_at=now() where id=$1", [user.id, dummyPassword]);
    await query("delete from sessions where user_id=$1", [user.id]);
  });
}

export const staffRole = z.enum(["hospital", "blood_bank", "volunteer"]);
export const demoRoles = ["attendant", "hospital", "blood_bank", "donor", "volunteer", "org_admin", "platform_admin"] as const;
export type DemoRole = (typeof demoRoles)[number];
export const demoOrg = "10000000-0000-4000-8000-000000000001";
const alternateOrg = "10000000-0000-4000-8000-000000000002";
const demoNames = {
  attendant: "Ananya Rao", hospital: "Dr. Nila Menon", blood_bank: "Arjun Mathew", donor: "Dev Nair",
  volunteer: "Sana Joseph", org_admin: "Leela Thomas", platform_admin: "Kiran Iyer",
};
const demoId = (role: DemoRole) => "20000000-0000-4000-8000-" + String(demoRoles.indexOf(role) + 1).padStart(12, "0");

let seeded: Promise<void> | undefined;
export function seedDemo() {
  if (connectedWorkspaceEnabled()) throw new Error("Demo users are unavailable in the account workspace.");
  seeded ??= atomic(async () => {
    await query("select pg_advisory_xact_lock(623541556)");
    await query("insert into organizations(id,name,city,latitude,longitude,aliases,plan) values($1,'Anvaya Hospital','Kochi',9.96,76.29,array['anvaya','अन्वया','അൻവയ'],'pro'),($2,'Dayal Training Hospital','Bengaluru',12.97,77.59,array['dayal'],'starter') on conflict do nothing", [demoOrg, alternateOrg]);
    for (const role of demoRoles) {
      const orgId = ["hospital", "blood_bank", "volunteer", "org_admin"].includes(role) ? demoOrg : null;
      // Demo sign-in uses a route isolated to sandbox. Password login cannot authenticate these accounts.
      await query("insert into users(id,email,name,password,role,org_id) values($1,$2,$3,$4,$5,$6) on conflict do nothing",
        [demoId(role), role + demoDomain, demoNames[role], dummyPassword, role, orgId]);
    }
    await query("insert into donors(user_id,blood_group,components,city,radius,consent,available) values('20000000-0000-4000-8000-000000000004','B+',array['red_cells'],'Kochi',20,true,true) on conflict do nothing");
    await query("insert into stock(org_id,blood_group,component,units,observed_at) values($1,'B+','red_cells',3,now()) on conflict do nothing", [demoOrg]);
  }).catch((error: unknown) => {
    seeded = undefined;
    throw error;
  });
  return seeded;
}

export async function demoSignIn(role: DemoRole) {
  await seedDemo();
  const [user] = await query<{ id: string }>("select u.id from users u left join organizations o on o.id=u.org_id where u.id=$1 and u.email=$2 and u.role=$3 and u.active and (o.id is null or o.active)", [demoId(role), role + demoDomain, role]);
  assert(user, 404, "DEMO_ACCOUNT", "This demo account is unavailable.");
  return sessionFor(user.id);
}

export const orgUpdate = z.object({
  plan, sponsorship: z.string().trim().max(120), outreach: z.boolean(), expiresAt: z.iso.datetime().nullable(),
});
