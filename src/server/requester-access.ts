import { randomBytes, randomInt } from "node:crypto";
import { atomic, query } from "./db";
import { digest, sessionFor, throttle } from "./auth";
import { assert } from "./errors";

export const requesterDeviceCookie = "raktsetu_requester_device";
export const requesterDeviceAge = 30 * 24 * 60 * 60;
export const requesterDomain = "@requester.raktsetu.invalid";
const devicePattern = /^[A-Za-z0-9_-]{43}$/;

export async function issueRequesterCode(cookie?: string) {
  const device = cookie && devicePattern.test(cookie) ? cookie : randomBytes(32).toString("base64url");
  const key = digest(device);
  await throttle("requester:code:" + key, 5, 600);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await query(`insert into requester_codes(device_digest,code_digest,expires_at)
    values($1,$2,now()+interval '5 minutes')
    on conflict (device_digest) do update set code_digest=excluded.code_digest,expires_at=excluded.expires_at,attempts=5`,
  [key, digest(device + code)]);
  return { device, code };
}

export async function verifyRequesterCode(device: string | undefined, code: string) {
  assert(device && devicePattern.test(device), 422, "REQUESTER_CODE", "Get a new requester code.");
  const key = digest(device);
  const token = await atomic(async () => {
    const [attempt] = await query<{ matched: boolean }>(`update requester_codes set attempts=attempts-1
      where device_digest=$1 and expires_at>clock_timestamp() and attempts>0 returning code_digest=$2 as matched`, [key, digest(device + code)]);
    if (!attempt?.matched) return undefined;
    await query("delete from requester_codes where device_digest=$1", [key]);
    const email = key + requesterDomain;
    const [account] = await query<{ id: string }>(`insert into users(email,name,password,role) values($1,'Requester','','attendant')
      on conflict (email) do update set name=users.name where users.role='attendant' and users.active returning id`, [email]);
    assert(account, 409, "REQUESTER_ACCESS", "This training account is unavailable.");
    return sessionFor(account.id);
  });
  assert(token, 422, "REQUESTER_CODE", "The requester code is incorrect or expired. Try again or get a new code.");
  return token;
}
