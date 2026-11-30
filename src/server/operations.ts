
import { z } from "zod";
import { city, component, group, hasEntitlement, type Identity, type Plan } from "../lib/domain";
import { lockActor, orgUpdate, staffRole } from "./auth";
import { activeSql, audit, donorEligibilitySql, expireRequests } from "./coordination";
import { atomic, query } from "./db";
import { assert, notFound } from "./errors";

export const donorInput = z.object({
  bloodGroup: group, components: z.array(component).min(1).max(5), city,
  radius: z.number().int().min(1).max(100), consent: z.boolean(), available: z.boolean(),
}).strict();
export type DonorProfile = z.infer<typeof donorInput>;
export const responseState = z.enum(["interested", "accepted", "declined", "withdrawn"]);
export const staffResponse = z.enum(["scheduled", "attended", "donation_confirmed"]);
const responses: Record<string, string[]> = {
  invited: ["interested", "accepted", "declined", "withdrawn"],
  interested: ["accepted", "declined", "withdrawn"], accepted: ["withdrawn", "scheduled"],
  scheduled: ["withdrawn", "attended"], attended: ["donation_confirmed"],
};

export async function donorProfile(user: Identity) {
  assert(user.role === "donor", 403, "DONOR_ONLY", "This area is for donors.");
  const [profile] = await query<DonorProfile>('select blood_group as "bloodGroup",components,city,radius,consent,available from donors where user_id=$1', [user.id]);
  return profile ?? null;
}

export const volunteerInput = z.object({ city: city.nullable() }).strict();
export async function volunteerInterest(user: Identity) {
  assert(user.role === "attendant" || user.role === "donor", 403, "VOLUNTEER_SCOPE", "Use a community account to register volunteer interest.");
  const [interest] = await query<z.infer<typeof volunteerInput>>("select city from volunteer_interest where user_id=$1", [user.id]);
  return interest ?? { city: null };
}
export async function updateVolunteerInterest(user: Identity, input: z.infer<typeof volunteerInput>) {
  assert(user.role === "attendant" || user.role === "donor", 403, "VOLUNTEER_SCOPE", "Use a community account to register volunteer interest.");
  return atomic(async () => {
    await lockActor(user);
    if (input.city) {
      await query("insert into volunteer_interest(user_id,city) values($1,$2) on conflict(user_id) do update set city=excluded.city,updated_at=now()", [user.id, input.city]);
    } else {
      await query("delete from volunteer_interest where user_id=$1", [user.id]);
    }
    await audit(input.city ? "volunteer_interest_registered" : "volunteer_interest_withdrawn", user.id, null, null);
  });
}
async function resolveCityCoordinates(cityName: string): Promise<{ latitude: number; longitude: number } | null> {
  const [fromCities] = await query<{ latitude: number; longitude: number }>(
    "select latitude,longitude from service_cities where lower(name)=lower($1) limit 1",
    [cityName],
  );
  if (fromCities) return fromCities;
  const [fromOrg] = await query<{ latitude: number; longitude: number }>(
    "select latitude,longitude from organizations where lower(city)=lower($1) and (latitude<>0 or longitude<>0) limit 1",
    [cityName],
  );
  if (fromOrg) return fromOrg;
  try {
    const res = await fetch(
      "https://nominatim.openstreetmap.org/search?q=" + encodeURIComponent(cityName + ", India") + "&countrycodes=in&format=jsonv2&limit=1",
      { headers: { "User-Agent": "RaktSetu/0.1 (blood-request-coordination)" }, signal: AbortSignal.timeout(1500) },
    );
    if (!res.ok) return null;
    const rows = await res.json() as Array<{ lat?: string; lon?: string }>;
    const lat = Number(rows[0]?.lat);
    const lon = Number(rows[0]?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { latitude: lat, longitude: lon };
  } catch {}
  return null;
}

export async function saveDonor(user: Identity, input: DonorProfile) {
  assert(user.role === "donor", 403, "DONOR_ONLY", "This area is for donors.");
  const coords = await resolveCityCoordinates(input.city);
  return atomic(async () => {
    await lockActor(user);
    await query("select pg_advisory_xact_lock(623541557)");
    if (coords) {
      await query("insert into service_cities(name,latitude,longitude) values($1,$2,$3) on conflict (name) do nothing", [input.city, coords.latitude, coords.longitude]);
    }
    await query("insert into donors(user_id,blood_group,components,city,radius,consent,available,latitude,longitude) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(user_id) do update set blood_group=excluded.blood_group,components=excluded.components,city=excluded.city,radius=excluded.radius,consent=excluded.consent,available=excluded.available,latitude=excluded.latitude,longitude=excluded.longitude,updated_at=now()",
      [user.id, input.bloodGroup, [...new Set(input.components)], input.city, input.radius, input.consent, input.available && input.consent, coords?.latitude ?? null, coords?.longitude ?? null]);
    await query("with changed as (update invitations i set state='withdrawn',updated_at=now() from requests r join organizations o on o.id=r.org_id cross join donors d left join service_cities c on lower(c.name)=lower(d.city) where i.request_id=r.id and i.donor_id=$1 and d.user_id=i.donor_id and i.state in ('invited','interested','accepted','scheduled') and not (" + donorEligibilitySql + ") returning i.id) update outbox set state='closed' where invitation_id in (select id from changed) and state='pending'", [user.id]);
    await audit("donor_preferences_updated", user.id, null, null, { consent: input.consent, available: input.available && input.consent });
  });
}

export type DonorInvitation = { id: string; state: string; hospital: string; city: string; bloodGroup: string; component: keyof typeof import("../lib/domain").components; deadline: string; delivery: string; createdAt: string };
export async function donorInvitations(user: Identity) {
  assert(user.role === "donor", 403, "DONOR_ONLY", "This area is for donors.");
  await runMaintenance();
  return query<DonorInvitation>(
    'select i.id,case when i.state in (\'invited\',\'interested\',\'accepted\',\'scheduled\') and (r.deadline<=statement_timestamp() or not o.active or not o.outreach_enabled or not (r.' + activeSql + ')) then \'closed\' else i.state end as state,o.name as hospital,o.city,r.blood_group as "bloodGroup",r.component,r.deadline,b.state as delivery,i.created_at as "createdAt" from invitations i join requests r on r.id=i.request_id join organizations o on o.id=r.org_id join outbox b on b.invitation_id=i.id where i.donor_id=$1 order by i.created_at desc limit 50',
    [user.id],
  );
}

export async function respond(user: Identity, id: string, state: string) {
  assert(user.role === "donor" || user.role === "blood_bank", 403, "RESPONSE_ROLE", "Your role cannot update this response.");
  assert((user.role === "donor" ? responseState : staffResponse).safeParse(state).success, 403, "RESPONSE_ROLE", "Your role cannot record this response.");
  return atomic(async () => {
    await lockActor(user);
    const [scope] = await query<{ request_id: string; org_id: string }>(
      "select r.id as request_id,r.org_id from invitations i join requests r on r.id=i.request_id where i.id=$1 and (($2='donor' and i.donor_id=$3) or ($2='blood_bank' and r.org_id=$4)) for update of r",
      [id, user.role, user.id, user.orgId],
    );
    notFound(scope);
    if (user.role === "donor") {
      const [org] = await query<{ active: boolean; outreach_enabled: boolean }>("select active,outreach_enabled from organizations where id=$1 for share", [scope.org_id]);
      assert(org?.active && org.outreach_enabled, 409, "RESPONSE_STATE", "This response is unavailable.");
    }
    const [row] = await query<{ state: string; open: boolean; eligible: boolean }>(
      "select i.state,(o.active and o.outreach_enabled and r.deadline>clock_timestamp() and r." + activeSql + ") as open,(" + donorEligibilitySql + ") as eligible from invitations i join requests r on r.id=i.request_id join organizations o on o.id=r.org_id join donors d on d.user_id=i.donor_id left join service_cities c on lower(c.name)=lower(d.city) where i.id=$1 for update of i", [id],
    );
    assert(row?.open && row.eligible, 409, "RESPONSE_STATE", "This response is unavailable.");
    if (row.state === state) return { state };
    assert(responses[row.state]?.includes(state), 409, "RESPONSE_STATE", "This response is unavailable.");
    await query("update invitations set state=$2,updated_at=now(),first_response_at=case when $3 then coalesce(first_response_at,now()) else first_response_at end where id=$1", [id, state, user.role === "donor"]);
    if (state === "declined" || state === "withdrawn") await query("update outbox set state='closed' where invitation_id=$1 and state='pending'", [id]);
    await audit("donor_" + state, user.id, scope.org_id, scope.request_id);
    return { state };
  });
}

export async function runMaintenance() {
  await expireRequests();
  return atomic(async () => {
    // The sandbox transport records an in-app delivery and performs no network calls.
    const delivered = await query<{ id: string }>(
      "with eligible as (select b.id from outbox b join invitations i on i.id=b.invitation_id join donors d on d.user_id=i.donor_id left join service_cities c on lower(c.name)=lower(d.city) join requests r on r.id=i.request_id join organizations o on o.id=r.org_id join users u on u.id=d.user_id where b.state='pending' and b.next_at<=now() and i.state='invited' and (" + donorEligibilitySql + ") and o.active and o.outreach_enabled and u.active and r.deadline>statement_timestamp() and r." + activeSql + " order by b.next_at limit 50 for update of b skip locked) update outbox b set state='simulated',attempts=b.attempts+1,delivered_at=now() from eligible e where b.id=e.id returning b.id",
    );
    await query("delete from sessions where expires_at<=now()");
    await query("delete from rate_buckets where expires_at<=now()");
    await query("delete from account_invitations where expires_at<=now()");
    await query("delete from requester_codes where expires_at<=now()");
    return delivered.length;
  });
}

export type Metrics = {
  total: number; active: number; verified: number; fulfilled: number; urgent: number; awaiting: number;
  medianVerify: number | null; medianFulfill: number | null; duplicates: number; invites: number; donorResponses: number;
};
export async function metrics(user: Identity, from?: string, to?: string) {
  assert(user.orgId && user.role !== "volunteer", 403, "METRICS_SCOPE", "Metrics are available to authorized institutional staff.");
  await expireRequests();
  const [row] = await query<Metrics>(
    'with chosen as (select * from requests where org_id=$1 and ($2::timestamptz is null or created_at >= $2) and ($3::timestamptz is null or created_at < $3)), outcomes as (select a.request_id,min(a.created_at) as occurred from audit_events a join chosen c on c.id=a.request_id where a.action=\'fulfill\' and a.detail->>\'to\'=\'fulfilled\' group by a.request_id) '
    + 'select count(*)::int as total,count(*) filter(where c.deadline>statement_timestamp() and c.' + activeSql + ')::int as active,count(c.verified_at)::int as verified,count(*) filter(where c.status=\'fulfilled\')::int as fulfilled,count(*) filter(where c.urgency=\'urgent\' and c.deadline>statement_timestamp() and c.' + activeSql + ')::int as urgent,count(*) filter(where c.status=\'awaiting_clinical\' and c.deadline>statement_timestamp())::int as awaiting, '
    + 'round((percentile_cont(0.5) within group(order by extract(epoch from c.verified_at-c.created_at)/60))::numeric,2)::float as "medianVerify", round((percentile_cont(0.5) within group(order by extract(epoch from outcomes.occurred-c.created_at)/60))::numeric,2)::float as "medianFulfill", '
    + '(select count(distinct d.request_id)::int from request_duplicates d join chosen n on n.id=d.request_id) as duplicates, (select count(*)::int from invitations i join chosen n on n.id=i.request_id) as invites, '
    + '(select count(*)::int from invitations i join chosen n on n.id=i.request_id where i.first_response_at is not null) as "donorResponses" from chosen c left join outcomes on outcomes.request_id=c.id',
    [user.orgId, from ?? null, to ?? null],
  );
  return row;
}

export type Org = { id: string; name: string; city: string; active: boolean; plan: Plan; expiresAt: string | null; sponsorship: string | null; outreach: boolean; verified?: boolean; staffCount?: number };
const orgColumns = 'id,name,city,active,plan,plan_expires as "expiresAt",sponsorship,outreach_enabled as outreach';
function orgAdmin(user: Identity) {
  assert(user.role === "org_admin" && user.orgId, 403, "ORG_ADMIN", "Organization administrator access is required.");
  return user.orgId;
}

async function stopOrganizationOutreach(orgId: string) {
  await query("with closed as (update invitations i set state='closed',updated_at=now() from requests r where i.request_id=r.id and r.org_id=$1 and i.state in ('invited','interested','accepted','scheduled') returning i.id) update outbox set state='closed' where invitation_id in (select id from closed) and state='pending'", [orgId]);
}
export async function organization(user: Identity) {
  const id = orgAdmin(user);
  const [org] = await query<Org>("select " + orgColumns + " from organizations where id=$1", [id]);
  const [staff, history] = await Promise.all([
    query<{ id: string; name: string; active: boolean; role: keyof typeof import("../lib/domain").roleLabels }>("select id,name,role,active from users where org_id=$1 order by name limit 100", [id]),
    query<{ action: string; createdAt: string }>('select action,created_at as "createdAt" from audit_events where org_id=$1 order by id desc limit 30', [id]),
  ]);
  return { org, staff, history };
}

export async function updateOrg(user: Identity, input: z.infer<typeof orgUpdate>) {
  const id = orgAdmin(user);
  return atomic(async () => {
    await lockActor(user, true);
    await query("update organizations set plan=$2,sponsorship=$3,outreach_enabled=$4,plan_expires=$5 where id=$1", [id, input.plan, input.sponsorship || null, input.outreach, input.expiresAt]);
    if (!input.outreach) await stopOrganizationOutreach(id);
    await audit("sandbox_organization_updated", user.id, id, null, { plan: input.plan, outreach: input.outreach });
  });
}

export const staffInput = z.object({ id: z.uuid(), role: staffRole, active: z.boolean() }).strict();
export async function updateStaff(user: Identity, input: z.infer<typeof staffInput>) {
  const id = orgAdmin(user);
  return atomic(async () => {
    await lockActor(user);
    const updated = await query("update users set role=$3,active=$4 where id=$1 and org_id=$2 and role in ('hospital','blood_bank','volunteer') returning id", [input.id, id, input.role, input.active]);
    notFound(updated.length);
    await query("delete from sessions where user_id=$1", [input.id]);
    await audit("staff_permissions_updated", user.id, id, null, { role: input.role, active: input.active });
  });
}
export function platformOrganizations(user: Identity) {
  assert(user.role === "platform_admin", 403, "PLATFORM_ADMIN", "Platform administrator access is required.");
  return query<Org>('select o.id,o.name,o.city,o.active,o.plan,o.plan_expires as "expiresAt",o.sponsorship,o.outreach_enabled as outreach,o.verified,(select count(*)::int from users u where u.org_id=o.id and u.active) as "staffCount" from organizations o order by o.verified asc,o.name limit 500');
}
export async function platformToggle(user: Identity, id: string, active: boolean) {
  assert(user.role === "platform_admin", 403, "PLATFORM_ADMIN", "Platform administrator access is required.");
  return atomic(async () => {
    await lockActor(user);
    const result = await query("update organizations set active=$2 where id=$1 returning id", [id, active]);
    notFound(result.length);
    if (!active) {
      await stopOrganizationOutreach(id);
      await query("delete from sessions where user_id in (select id from users where org_id=$1)", [id]);
    }
    await audit("sandbox_organization_access_updated", user.id, id, null, { active });
  });
}
export async function exportMetrics(user: Identity, from?: string, to?: string) {
  const id = orgAdmin(user);
  const [org] = await query<Org>("select " + orgColumns + " from organizations where id=$1", [id]);
  assert(hasEntitlement(org.plan, org.expiresAt), 403, "PLAN_ENTITLEMENT", "Aggregate CSV export requires an active Pro or Enterprise plan.");
  const data = await metrics(user, from, to);
  return "metric,value\r\n" + Object.entries(data).map(([key, value]) => key + "," + (value ?? "")).join("\r\n") + "\r\n";
}
