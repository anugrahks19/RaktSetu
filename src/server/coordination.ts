
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { canTransition, component, group, stockFreshnessMs, submission, terminal, unitCount, validateDeadline, verificationFields, type HospitalAliases, type Identity, type PublicRequest, type RequestRecord, type Status, type Submission } from "../lib/domain";
import { digest, lockActor } from "./auth";
import { atomic, query } from "./db";
import { AppError, assert, notFound } from "./errors";

export const evidence = z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9][a-zA-Z0-9 ._/-]*$/);
export const requestStep = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify"), version: z.int().positive(), reference: evidence, reviewed: z.literal(true) }).strict(),
  z.object({ action: z.literal("reject"), version: z.int().positive(), reason: z.enum(["mismatch", "unable_to_verify", "duplicate"]) }).strict(),
  z.object({ action: z.literal("fulfill"), version: z.int().positive(), reference: evidence, units: unitCount, confirmed: z.literal(true) }).strict(),
  z.object({ action: z.enum(["cancel", "check", "invite"]), version: z.int().positive() }).strict(),
  z.object({ action: z.literal("edit"), version: z.int().positive(), request: submission }).strict(),
]);
export type Step = z.infer<typeof requestStep>;
export const activeSql = "status not in ('fulfilled','cancelled','expired','rejected')";
const donorLat = "coalesce(d.latitude, c.latitude)";
const donorLon = "coalesce(d.longitude, c.longitude)";
export const donorEligibilitySql = "d.consent and d.available and blood_compatible(d.blood_group,r.blood_group,r.component) and r.component=any(d.components) "
  + `and (case when ${donorLat} is not null and ${donorLon} is not null then `
  + `12742*asin(least(1,sqrt(power(sin(radians(${donorLat}-o.latitude)/2),2)+cos(radians(${donorLat}))*cos(radians(o.latitude))*power(sin(radians(${donorLon}-o.longitude)/2),2))))<=d.radius `
  + "else lower(o.city)=lower(d.city) end)";
const elapsed = "r.deadline<=statement_timestamp() and r." + activeSql;
const statusSql = "case when " + elapsed + " then 'expired' else r.status end";
const updatedSql = "case when " + elapsed + " then greatest(r.updated_at,r.deadline) else r.updated_at end";
const brief = 'r.id,' + statusSql + ' as status,r.created_at as "createdAt",' + updatedSql + ' as "updatedAt",o.name as hospital,o.city';
const requestColumns = brief + ',r.org_id as "orgId",r.blood_group as "bloodGroup",r.component,r.units,r.fulfilled_units as "fulfilledUnits",r.deadline,r.language,r.source,r.urgency,r.version,r.confirmed_at as "confirmedAt",r.verified_at as "verifiedAt",u.contact_verified as "contactVerified"';
const selectRequest = "select " + requestColumns + " from requests r join organizations o on o.id=r.org_id join users u on u.id=r.owner_id ";

export async function audit(action: string, actorId: string | null, orgId: string | null, requestId: string | null, detail: object = {}) {
  await query("insert into audit_events(action,actor_id,org_id,request_id,detail) values($1,$2,$3,$4,$5)", [action, actorId, orgId, requestId, JSON.stringify(detail)]);
}

export async function idempotent<T>(user: Identity, key: string, fingerprint: string, operation: () => Promise<T>) {
  return atomic(async () => {
    await lockActor(user);
    const [record] = await query<{ fingerprint: string; result: T }>("select fingerprint,result from idempotency where actor_id=$1 and key=$2", [user.id, key]);
    if (record) {
      assert(record.fingerprint === fingerprint, 409, "IDEMPOTENCY_MISMATCH", "This operation key belongs to a different action.");
      return record.result;
    }
    const result = await operation();
    await query("insert into idempotency(actor_id,key,fingerprint,result) values($1,$2,$3,$4)", [user.id, key, fingerprint, JSON.stringify(result)]);
    return result;
  });
}

export function hospitals() {
  return query<HospitalAliases>("select id,name,city,contact,aliases,verified,address from organizations where active order by verified desc,name limit 500");
}

function assertSubmission(input: Submission) {
  assert(validateDeadline(input.deadline), 422, "DEADLINE", "Choose a future deadline within 30 days in Indian Standard Time.");
  assert(!["forwarded", "upload"].includes(input.source) || input.forwardedAuthorized, 422, "FORWARD_AUTHORIZATION", "Confirm that the forwarded request is current and authorized.");
}

function findDuplicates(input: Submission, ownerId: string, except?: string) {
  return query<{ id: string; own: boolean }>(
    "select id,(owner_id=$5) as own from requests where org_id=$1 and blood_group=$2 and component=$3 and deadline between $4::timestamptz-interval '12 hours' and $4::timestamptz+interval '12 hours' and deadline>clock_timestamp() and " + activeSql + " and ($6::uuid is null or id<>$6) order by own desc,created_at desc,id limit 10",
    [input.hospitalId, input.bloodGroup, input.component, input.deadline, ownerId, except ?? null],
  );
}

export async function createRequest(user: Identity, key: string, input: Submission) {
  assert(user.role === "attendant", 403, "ATTENDANT_ONLY", "Sign in as an attendant to submit a request.");
  return idempotent(user, key, digest("create" + JSON.stringify(input)), async () => {
    assertSubmission(input);
    await query("select pg_advisory_xact_lock(hashtext($1))", [input.hospitalId]);
    const [org] = await query("select id from organizations where id=$1 and active for share", [input.hospitalId]);
    assert(org, 422, "HOSPITAL", "Select a hospital from the directory.");
    const matches = await findDuplicates(input, user.id);
    assert(!matches.some(match => match.own) || input.acknowledgeDuplicate, 409, "POSSIBLE_DUPLICATE", "You have a similar active request. Check with the hospital before continuing.");
    const [created] = await query<{ id: string }>(
      "insert into requests(owner_id,org_id,blood_group,component,units,deadline,language,source,urgency) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
      [user.id, input.hospitalId, input.bloodGroup, input.component, input.units, input.deadline, input.language, input.source, input.urgency],
    );
    for (const match of matches) await query("insert into request_duplicates values($1,$2)", [created.id, match.id]);
    await audit("submitted", user.id, input.hospitalId, created.id, { duplicateCount: matches.length, confirmedFields: verificationFields, forwardedAuthorized: input.forwardedAuthorized });
    return created;
  });
}

function scope(user: Identity) {
  if (user.role === "attendant") return { column: "r.owner_id", value: user.id };
  assert(user.orgId, 403, "REQUEST_SCOPE", "This account does not have access to these requests.");
  return { column: "r.org_id", value: user.orgId };
}

export async function getRequests(user: Identity, offset = 0, from?: string, to?: string, urgent = false) {
  const { column, value } = scope(user);
  await expireRequests();
  const base = user.role === "volunteer" ? "select " + brief + " from requests r join organizations o on o.id=r.org_id " : selectRequest;
  return query<RequestRecord>(base + "where " + column + "=$1 and ($3::timestamptz is null or r.created_at >= $3) and ($4::timestamptz is null or r.created_at < $4) and (not $5::boolean or (r.urgency='urgent' and r.deadline>statement_timestamp() and r." + activeSql + ")) order by r.created_at desc,r.id limit 20 offset $2", [value, offset, from ?? null, to ?? null, urgent && user.role !== "volunteer"]);
}

async function readScoped(user: Identity, id: string, lock = false) {
  assert(user.role !== "volunteer", 403, "REQUEST_SCOPE", "This account can view coordination summaries only.");
  const { column, value } = scope(user);
  const [request] = await query<RequestRecord>(selectRequest + "where r.id=$1 and " + column + "=$2" + (lock ? " for update of r" : ""), [id, value]);
  notFound(request);
  return request;
}

export async function getRequest(user: Identity, id: string) {
  await readScoped(user, id);
  await expireRequests(id);
  const request = await readScoped(user, id);
  const [events, links, duplicates, responses] = await Promise.all([
    query<{ action: string; createdAt: string }>('select action,created_at as "createdAt" from audit_events where request_id=$1 order by id desc limit 50', [id]),
    query<{ active: boolean }>("select exists(select 1 from share_links where request_id=$1 and revoked_at is null and expires_at>now()) as active", [id]),
    query<{ count: number }>("select count(*)::int as count from request_duplicates d join requests candidate on candidate.id=d.possible_match where d.request_id=$1 and ($2::uuid is null or candidate.owner_id=$2)", [id, user.role === "attendant" ? user.id : null]),
    user.role === "blood_bank" || user.role === "hospital"
      ? query<{ id: string; name: string; state: string }>("select i.id,u.name,i.state from invitations i join users u on u.id=i.donor_id where i.request_id=$1 order by i.created_at limit 100", [id])
      : [],
  ]);
  return { request, events, shareActive: links[0].active, possibleDuplicates: duplicates[0].count, responses };
}

function authorizeStep(user: Identity, action: string) {
  const allowed: Record<string, string[]> = {
    cancel: ["attendant", "hospital"], edit: ["attendant"], verify: ["hospital"], reject: ["hospital"],
    fulfill: ["hospital", "blood_bank"], check: ["hospital", "blood_bank"], invite: ["blood_bank"],
  };
  assert(allowed[action]?.includes(user.role), 403, "ACTION_FORBIDDEN", "Your role cannot perform this action.");
}

async function closeRecruitment(id: string) {
  await query("update invitations set state='closed',updated_at=now() where request_id=$1 and state in ('invited','interested','accepted','scheduled')", [id]);
  await query("update outbox set state='closed' where invitation_id in (select id from invitations where request_id=$1) and state='pending'", [id]);
}

export async function expireRequests(id?: string) {
  return atomic(async () => {
    const expired = await query<{ id: string; org_id: string }>(
      "with elapsed as (select id from requests where ($1::uuid is null or id=$1) and deadline<=now() and " + activeSql + " order by deadline limit 100 for update skip locked) update requests r set status='expired',version=r.version+1,updated_at=now() from elapsed where r.id=elapsed.id returning r.id,r.org_id",
      [id ?? null],
    );
    for (const request of expired) {
      await closeRecruitment(request.id);
      await audit("expired", null, request.org_id, request.id);
    }
    return expired.length;
  });
}

async function invite(request: RequestRecord) {
  const invited = await query<{ id: string }>(
    "insert into invitations(request_id,donor_id) select r.id,d.user_id from requests r join organizations o on o.id=r.org_id cross join donors d join users u on u.id=d.user_id left join service_cities c on lower(c.name)=lower(d.city) "
    + "where r.id=$1 and r.deadline>clock_timestamp() and o.outreach_enabled and o.active and u.active and " + donorEligibilitySql + " "
    + "and (select count(*) from invitations i where i.donor_id=d.user_id and i.created_at>now()-interval '7 days')<3 "
    + "and not exists(select 1 from invitations i where i.donor_id=d.user_id and i.request_id=$1) order by (d.blood_group=r.blood_group) desc,d.user_id limit 50 on conflict do nothing returning id",
    [request.id],
  );
  for (const row of invited) await query("insert into outbox(invitation_id) values($1) on conflict do nothing", [row.id]);
  return invited.length;
}

export async function stepRequest(user: Identity, id: string, key: string, step: Step) {
  authorizeStep(user, step.action);
  await readScoped(user, id);
  await expireRequests(id);
  return idempotent(user, key, digest(id + JSON.stringify(step)), async () => {
    const request = await readScoped(user, id, true);
    assert(request.version === step.version, 409, "STALE_VERSION", "This request changed. Reload the latest state before acting.");
    assert(canTransition(request.status, step.action) && validateDeadline(new Date(request.deadline).toISOString()), 409, "INVALID_STATE", "This action is unavailable in the current request state.");
    let next: Status = request.status;
    const details: Record<string, unknown> = {};
    let fulfilled = request.fulfilledUnits;
    let requisition: string | null = null;

    switch (step.action) {
      case "verify":
        requisition = step.reference;
        next = "verified";
        break;
      case "reject":
        details.reason = step.reason;
        next = "rejected";
        break;
      case "cancel":
        next = "cancelled";
        break;
      case "check":
        next = "checking_availability";
        break;
      case "invite":
        await query("select pg_advisory_xact_lock(623541557)");
        details.invited = await invite(request);
        if (details.invited && request.status !== "partial") next = "coordinating";
        break;
      case "fulfill": {
        assert(step.units <= request.units - fulfilled, 422, "UNITS_REMAINING", "Enter a quantity within the outstanding requirement.");
        try {
          await query("insert into fulfillments(request_id,actor_id,units,reference) values($1,$2,$3,$4)",
            [id, user.id, step.units, step.reference]);
        } catch (error) {
          if (error && typeof error === "object" && "code" in error && error.code === "23505") {
            throw new AppError(409, "FULFILLMENT_REPLAY", "This institutional outcome reference was already recorded.");
          }
          throw error;
        }
        fulfilled += step.units;
        details.units = step.units;
        next = fulfilled === request.units ? "fulfilled" : "partial";
        break;
      }
      case "edit": {
        const input = step.request;
        assert(input.source === request.source && input.language === request.language, 422, "REQUEST_PROVENANCE", "Keep the original intake source and language when editing this request.");
        assertSubmission(input);
        assert(input.hospitalId === request.orgId, 422, "HOSPITAL_EDIT", "Cancel and submit a new request to change the hospital.");
        await query("select pg_advisory_xact_lock(hashtext($1))", [request.orgId]);
        const matches = await findDuplicates(input, user.id, id);
        assert(!matches.some(match => match.own) || input.acknowledgeDuplicate, 409, "POSSIBLE_DUPLICATE", "You have a similar active request. Check with the hospital before continuing.");
        await query("update requests set blood_group=$2,component=$3,units=$4,deadline=$5,confirmed_at=now(),urgency=$6 where id=$1",
          [id, input.bloodGroup, input.component, input.units, input.deadline, input.urgency]);
        await query("delete from request_duplicates where request_id=$1", [id]);
        for (const match of matches) await query("insert into request_duplicates values($1,$2)", [id, match.id]);
        details.confirmedFields = verificationFields;
        details.duplicateCount = matches.length;
        break;
      }
    }
    await query("update requests set status=$2,fulfilled_units=$3,version=version+1,updated_at=clock_timestamp(),verified_at=case when $5::text is null then verified_at else clock_timestamp() end,verified_by=case when $5::text is null then verified_by else $4::uuid end,requisition=coalesce($5,requisition) where id=$1", [id, next, fulfilled, user.id, requisition]);
    if (terminal.includes(next)) await closeRecruitment(id);
    const noInvitations = step.action === "invite" && details.invited === 0;
    await audit(noInvitations ? "invite_no_candidates" : step.action, user.id, request.orgId, id, { ...details, from: request.status, to: next });
    return { id, status: next, version: request.version + 1, ...(step.action === "invite" ? { invited: Number(details.invited) } : {}) };
  });
}

export async function manageShare(user: Identity, id: string, revoke: boolean) {
  assert(user.role === "attendant", 403, "SHARE_OWNER", "Only the request owner can manage its share link.");
  return atomic(async () => {
    await lockActor(user);
    const request = await readScoped(user, id, true);
    await query("update share_links set revoked_at=now() where request_id=$1 and revoked_at is null", [id]);
    if (revoke) {
      await audit("share_revoked", user.id, request.orgId, id);
      return { token: null };
    }
    const token = randomBytes(32).toString("base64url");
    await query("insert into share_links(digest,request_id,expires_at) values($1,$2,now()+interval '7 days')", [digest(token), id]);
    await audit("share_created", user.id, request.orgId, id);
    return { token };
  });
}

export async function publicRequest(token: string): Promise<PublicRequest> {
  assert(/^[\w-]{43}$/.test(token), 404, "SHARE_UNKNOWN", "This link is invalid, expired or revoked.");
  const key = digest(token);
  const [link] = await query<{ id: string }>("select request_id as id from share_links where digest=$1 and revoked_at is null and expires_at>now()", [key]);
  assert(link, 404, "SHARE_UNKNOWN", "This link is invalid, expired or revoked.");
  await expireRequests(link.id);
  const [row] = await query<PublicRequest>(
    'with shared as (select o.name as hospital,o.city,' + statusSql + ' as status,' + updatedSql + ' as "updatedAt",r.verified_at is not null as verified,r.blood_group,r.component,r.units,r.fulfilled_units from share_links s join requests r on r.id=s.request_id join organizations o on o.id=r.org_id where s.digest=$1 and s.revoked_at is null and s.expires_at>now() and o.active), visibility as (select *,verified and status not in (\'cancelled\',\'expired\',\'rejected\') as show_details from shared) select hospital,city,status,"updatedAt",verified,case when show_details then blood_group end as "bloodGroup",case when show_details then component end as component,case when show_details then units end as units,case when show_details then units-fulfilled_units end as remaining from visibility',
    [key],
  );
  assert(row, 404, "SHARE_UNKNOWN", "This link is invalid, expired or revoked.");
  return row;
}

export const stockInput = z.object({ bloodGroup: group, component, units: z.number().int().min(0).max(999) }).strict();
export interface AvailabilityAdapter {
  list(orgId: string): Promise<StockObservation[]>;
}
export type StockObservation = Omit<z.infer<typeof stockInput>, "units"> & { units: number | null; hospital: string; observedAt: string; contact: string | null; source: string; stale: boolean; synthetic: boolean };
const institutionStock: AvailabilityAdapter = {
  async list(orgId) {
    return query<StockObservation>('with observations as (select s.*,o.name,o.contact,s.observed_at<=statement_timestamp()-($2::int * interval \'1 second\') as stale from stock s join organizations o on o.id=s.org_id where s.org_id=$1 and o.active) select blood_group as "bloodGroup",component,case when not stale then units end as units,name as hospital,contact,observed_at as "observedAt",stale,\'Institution sandbox\' as source,true as synthetic from observations order by observed_at desc limit 100', [orgId, stockFreshnessMs / 1000]);
  },
};
export function getStock(user: Identity) {
  assert(user.orgId && ["hospital", "blood_bank", "org_admin"].includes(user.role), 403, "STOCK_SCOPE", "Stock is available to authorized institutional staff.");
  return institutionStock.list(user.orgId);
}
export async function saveStock(user: Identity, input: z.infer<typeof stockInput>) {
  assert(user.orgId && user.role === "blood_bank", 403, "STOCK_SCOPE", "A blood bank coordinator must record stock.");
  return atomic(async () => {
    await lockActor(user);
    await query("insert into stock(org_id,blood_group,component,units,recorded_by) values($1,$2,$3,$4,$5) on conflict(org_id,blood_group,component) do update set units=excluded.units,recorded_by=excluded.recorded_by,observed_at=now()", [user.orgId, input.bloodGroup, input.component, input.units, user.id]);
    await audit("stock_recorded", user.id, user.orgId, null, input);
  });
}
