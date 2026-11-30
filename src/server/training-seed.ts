import { randomBytes } from "node:crypto";
import { trainingAccounts } from "../lib/demo-accounts";
import { atomic, query } from "./db";
import { passwordHash } from "./auth";

const SEED_REQUESTER_EMAIL = "training-requester@raktsetu-seed.invalid";

const sampleInstitutions = [
  { name: "Anvaya Hospital", city: "Kochi", lat: 9.96, lon: 76.29, aliases: ["anvaya", "अन्वया", "അൻവയ"], plan: "pro", active: true, outreach: true },
  { name: "Amrita Institute of Medical Sciences", city: "Kochi", lat: 10.032, lon: 76.291, aliases: ["amrita", "aims kochi"], plan: "enterprise", active: true, outreach: true },
  { name: "Aster Medcity", city: "Ernakulam", lat: 10.043, lon: 76.277, aliases: ["aster", "medcity"], plan: "pro", active: true, outreach: true },
  { name: "Rajagiri Hospital", city: "Aluva", lat: 10.089, lon: 76.388, aliases: ["rajagiri"], plan: "starter", active: true, outreach: true },
  { name: "KIMS Health Hospital", city: "Thiruvananthapuram", lat: 8.514, lon: 76.909, aliases: ["kims", "kims trivandrum"], plan: "pro", active: true, outreach: true },
  { name: "Manipal Hospital", city: "Bengaluru", lat: 12.959, lon: 77.648, aliases: ["manipal"], plan: "enterprise", active: true, outreach: true },
  { name: "St. John's Medical College Hospital", city: "Bengaluru", lat: 12.929, lon: 77.621, aliases: ["st johns", "st. john's"], plan: "starter", active: true, outreach: true },
  { name: "KEM Hospital Blood Centre", city: "Mumbai", lat: 19.002, lon: 72.842, aliases: ["kem hospital", "kem"], plan: "community", active: true, outreach: false },
  { name: "Dayal Training Hospital", city: "New Delhi", lat: 28.613, lon: 77.209, aliases: ["dayal"], plan: "starter", active: false, outreach: false },
] as const;

type SeedRequestSpec = {
  orgId: string;
  verifierId: string;
  group: string;
  comp: string;
  units: number;
  fulfilled: number;
  status: "awaiting_clinical" | "verified" | "checking_availability" | "coordinating" | "partial" | "fulfilled";
  urgency: "urgent" | "scheduled" | "unspecified";
  source: "voice" | "typed" | "forwarded";
  hoursLeft: number;
  createdAgoHrs: number;
  reqRef: string | null;
};

async function createSeededRequest(requesterId: string, item: SeedRequestSpec) {
  const [row] = await query<{ id: string }>(
    `insert into requests(
       owner_id,org_id,blood_group,component,units,fulfilled_units,deadline,language,source,urgency,status,confirmed_at,created_at,updated_at
     ) values(
       $1,$2,$3,$4,$5,0,now() + ($6::int * interval '1 hour'),'en-IN',$7,$8,'awaiting_clinical',
       now() - ($9::int * interval '1 hour'),now() - ($9::int * interval '1 hour'),now() - ($9::int * interval '1 hour')
     ) returning id`,
    [requesterId, item.orgId, item.group, item.comp, item.units, item.hoursLeft, item.source, item.urgency, item.createdAgoHrs],
  );

  await query(
    "insert into audit_events(action,actor_id,org_id,request_id,detail,created_at) values('submitted',$1,$2,$3,'{}',now() - ($4::int * interval '1 hour'))",
    [requesterId, item.orgId, row.id, item.createdAgoHrs],
  );

  if (!item.reqRef) return row.id;

  await query(
    `update requests set status='verified',verified_at=now() - (($3::int - 1) * interval '1 hour'),
     verified_by=$2,requisition=$4,version=version+1,updated_at=now() - (($3::int - 1) * interval '1 hour') where id=$1`,
    [row.id, item.verifierId, item.createdAgoHrs, item.reqRef],
  );
  await query(
    "insert into audit_events(action,actor_id,org_id,request_id,detail,created_at) values('verify',$1,$2,$3,'{\"to\":\"verified\"}',now() - (($4::int - 1) * interval '1 hour'))",
    [item.verifierId, item.orgId, row.id, item.createdAgoHrs],
  );

  if (item.status === "checking_availability" || item.status === "coordinating") {
    await query(
      "update requests set status=$2,version=version+1,updated_at=now() - (($3::int - 1) * interval '1 hour') where id=$1",
      [row.id, item.status, item.createdAgoHrs],
    );
  }

  if (item.fulfilled > 0) {
    await query(
      "insert into fulfillments(request_id,actor_id,units,reference) values($1,$2,$3,$4)",
      [row.id, item.verifierId, item.fulfilled, `SEED-OUT-${row.id.slice(0, 6).toUpperCase()}`],
    );
    await query(
      "update requests set fulfilled_units=$2,status=$3,version=version+1,updated_at=now() - (($4::int - 2) * interval '1 hour') where id=$1",
      [row.id, item.fulfilled, item.status, item.createdAgoHrs],
    );
    await query(
      "insert into audit_events(action,actor_id,org_id,request_id,detail,created_at) values('fulfill',$1,$2,$3,$4,now() - (($5::int - 2) * interval '1 hour'))",
      [item.verifierId, item.orgId, row.id, JSON.stringify({ to: item.status, units: item.fulfilled }), item.createdAgoHrs],
    );
  }

  return row.id;
}

export async function seedConnectedTrainingShowcase() {
  const alreadySeeded = await query("select 1 from users where email=$1 limit 1", [SEED_REQUESTER_EMAIL]);
  if (alreadySeeded.length > 0) return;

  const dummyHash = await passwordHash(randomBytes(24).toString("hex"));
  const adminAccount = trainingAccounts.find(a => a.role === "platform_admin")!;
  const staffAccount = trainingAccounts.find(a => a.role === "hospital")!;
  const bankAccount = trainingAccounts.find(a => a.role === "blood_bank")!;
  const donorAccount = trainingAccounts.find(a => a.role === "donor")!;
  const [adminHash, staffHash, bankHash, donorHash] = await Promise.all([
    passwordHash(adminAccount.password),
    passwordHash(staffAccount.password),
    passwordHash(bankAccount.password),
    passwordHash(donorAccount.password),
  ]);

  await atomic(async () => {
    await query("select pg_advisory_xact_lock(623541660)");
    const recheck = await query("select 1 from users where email=$1 limit 1", [SEED_REQUESTER_EMAIL]);
    if (recheck.length > 0) return;

    const orgIds = new Map<string, string>();
    for (const org of sampleInstitutions) {
      const [existing] = await query<{ id: string }>("select id from organizations where name=$1", [org.name]);
      if (existing) {
        orgIds.set(org.name, existing.id);
      } else {
        const [created] = await query<{ id: string }>(
          `insert into organizations(name,city,latitude,longitude,aliases,plan,active,outreach_enabled,verified)
           values($1,$2,$3,$4,$5,$6,$7,$8,true)
           on conflict (name) do update set city=excluded.city returning id`,
          [org.name, org.city, org.lat, org.lon, [...org.aliases], org.plan, org.active, org.outreach],
        );
        orgIds.set(org.name, created.id);
      }
    }

    const anvayaId = orgIds.get("Anvaya Hospital")!;
    const amritaId = orgIds.get("Amrita Institute of Medical Sciences")!;
    const asterId = orgIds.get("Aster Medcity")!;
    const rajagiriId = orgIds.get("Rajagiri Hospital")!;

    await query(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,'platform_admin',null) on conflict (email) do nothing",
      [adminAccount.email, adminAccount.name, adminHash],
    );
    await query(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,'hospital',$4) on conflict (email) do nothing",
      [staffAccount.email, staffAccount.name, staffHash, anvayaId],
    );
    await query(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,'blood_bank',$4) on conflict (email) do nothing",
      [bankAccount.email, bankAccount.name, bankHash, anvayaId],
    );
    await query(
      "insert into users(email,name,password,role,org_id) values($1,$2,$3,'donor',null) on conflict (email) do nothing",
      [donorAccount.email, donorAccount.name, donorHash],
    );
    await query(
      "insert into users(email,name,password,role,org_id) values($1,'Ananya Rao',$2,'attendant',null) on conflict (email) do nothing",
      [SEED_REQUESTER_EMAIL, dummyHash],
    );

    const extVerifiers = [
      ["amrita-verifier@raktsetu-seed.invalid", "Dr. Meera Nair", amritaId],
      ["aster-verifier@raktsetu-seed.invalid", "Dr. Vivek Menon", asterId],
      ["rajagiri-verifier@raktsetu-seed.invalid", "Dr. Thomas Kurian", rajagiriId],
    ] as const;
    const verifierByOrg = new Map<string, string>();
    for (const [email, name, orgId] of extVerifiers) {
      await query(
        "insert into users(email,name,password,role,org_id) values($1,$2,$3,'hospital',$4) on conflict (email) do nothing",
        [email, name, dummyHash, orgId],
      );
      const [{ id }] = await query<{ id: string }>("select id from users where email=$1", [email]);
      verifierByOrg.set(orgId, id);
    }

    const [{ id: requesterId }] = await query<{ id: string }>("select id from users where email=$1", [SEED_REQUESTER_EMAIL]);
    const [{ id: staffId }] = await query<{ id: string }>("select id from users where email=$1", [staffAccount.email]);
    const [{ id: donorId }] = await query<{ id: string }>("select id from users where email=$1", [donorAccount.email]);

    await query(
      "insert into donors(user_id,blood_group,components,city,radius,consent,available) values($1,'B+',array['red_cells','platelets','plasma'],'Kochi',30,true,true) on conflict do nothing",
      [donorId],
    );

    const stockRows = [
      ["A+", "red_cells", 12, 0],
      ["B+", "red_cells", 8, 0],
      ["O+", "red_cells", 15, 0],
      ["O-", "red_cells", 3, 0],
      ["AB+", "plasma", 6, 0],
      ["B+", "platelets", 4, 0],
      ["A-", "whole_blood", 5, 0],
      ["AB-", "cryoprecipitate", 2, 8],
    ] as const;
    for (const [bloodGroup, component, units, staleHours] of stockRows) {
      await query(
        `insert into stock(org_id,blood_group,component,units,observed_at,recorded_by)
         values($1,$2,$3,$4,now() - ($5::int * interval '1 hour'),$6) on conflict do nothing`,
        [anvayaId, bloodGroup, component, units, staleHours, staffId],
      );
    }

    const requestSeeds: SeedRequestSpec[] = [
      { orgId: anvayaId, verifierId: staffId, group: "O-", comp: "red_cells", units: 2, fulfilled: 0, status: "awaiting_clinical", urgency: "urgent", source: "voice", hoursLeft: 6, createdAgoHrs: 1, reqRef: null },
      { orgId: anvayaId, verifierId: staffId, group: "B+", comp: "platelets", units: 3, fulfilled: 0, status: "awaiting_clinical", urgency: "urgent", source: "forwarded", hoursLeft: 10, createdAgoHrs: 2, reqRef: null },
      { orgId: anvayaId, verifierId: staffId, group: "AB+", comp: "plasma", units: 2, fulfilled: 0, status: "verified", urgency: "scheduled", source: "typed", hoursLeft: 18, createdAgoHrs: 4, reqRef: "ANV-REQ-4101" },
      { orgId: anvayaId, verifierId: staffId, group: "A+", comp: "red_cells", units: 2, fulfilled: 0, status: "checking_availability", urgency: "urgent", source: "voice", hoursLeft: 14, createdAgoHrs: 5, reqRef: "ANV-REQ-4102" },
      { orgId: anvayaId, verifierId: staffId, group: "B+", comp: "red_cells", units: 3, fulfilled: 0, status: "coordinating", urgency: "urgent", source: "voice", hoursLeft: 24, createdAgoHrs: 6, reqRef: "ANV-REQ-4103" },
      { orgId: anvayaId, verifierId: staffId, group: "O+", comp: "whole_blood", units: 4, fulfilled: 2, status: "partial", urgency: "scheduled", source: "typed", hoursLeft: 30, createdAgoHrs: 8, reqRef: "ANV-REQ-4104" },
      { orgId: anvayaId, verifierId: staffId, group: "A-", comp: "plasma", units: 2, fulfilled: 2, status: "fulfilled", urgency: "scheduled", source: "typed", hoursLeft: 48, createdAgoHrs: 26, reqRef: "ANV-REQ-4105" },
      { orgId: anvayaId, verifierId: staffId, group: "AB-", comp: "red_cells", units: 1, fulfilled: 1, status: "fulfilled", urgency: "unspecified", source: "voice", hoursLeft: 72, createdAgoHrs: 52, reqRef: "ANV-REQ-4106" },
    ];

    const createdRequests: string[] = [];
    for (const item of requestSeeds) {
      createdRequests.push(await createSeededRequest(requesterId, item));
    }

    const externalSeeds: Array<{ spec: SeedRequestSpec; invState: string; responded: boolean }> = [
      { spec: { orgId: amritaId, verifierId: verifierByOrg.get(amritaId)!, group: "B+", comp: "platelets", units: 2, fulfilled: 0, status: "coordinating", urgency: "urgent", source: "typed", hoursLeft: 20, createdAgoHrs: 4, reqRef: "AMR-REQ-2201" }, invState: "invited", responded: false },
      { spec: { orgId: asterId, verifierId: verifierByOrg.get(asterId)!, group: "B+", comp: "plasma", units: 2, fulfilled: 0, status: "coordinating", urgency: "urgent", source: "typed", hoursLeft: 28, createdAgoHrs: 5, reqRef: "AST-REQ-2202" }, invState: "accepted", responded: true },
      { spec: { orgId: rajagiriId, verifierId: verifierByOrg.get(rajagiriId)!, group: "B+", comp: "red_cells", units: 2, fulfilled: 0, status: "coordinating", urgency: "scheduled", source: "typed", hoursLeft: 36, createdAgoHrs: 6, reqRef: "RAJ-REQ-2203" }, invState: "donation_confirmed", responded: true },
    ];

    const invitationTargets: Array<{ requestId: string; state: string; responded: boolean }> = [
      { requestId: createdRequests[4], state: "invited", responded: false },
    ];
    for (const ext of externalSeeds) {
      const requestId = await createSeededRequest(requesterId, ext.spec);
      invitationTargets.push({ requestId, state: ext.invState, responded: ext.responded });
    }

    for (const target of invitationTargets) {
      const [inv] = await query<{ id: string }>(
        `insert into invitations(request_id,donor_id,state,first_response_at)
         values($1,$2,$3,case when $4::boolean then now() - interval '1 hour' else null end)
         on conflict (request_id,donor_id) do nothing returning id`,
        [target.requestId, donorId, target.state, target.responded],
      );
      if (inv) {
        await query(
          "insert into outbox(invitation_id,state,attempts,delivered_at) values($1,'simulated',1,now() - interval '1 hour') on conflict do nothing",
          [inv.id],
        );
      }
    }
  });
}
