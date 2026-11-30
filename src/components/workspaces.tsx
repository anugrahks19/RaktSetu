
"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Bell, CircleUserRound, Droplet, HeartHandshake, LockKeyhole } from "lucide-react";
import { api, draftCacheKey, message } from "@/lib/client";
import { cities, components, dateLabel, deadlineFromIst, groups, hasEntitlement, istInput, roleLabels, stockFreshnessMs, type Identity, type Role } from "@/lib/domain";
import type { StockObservation } from "@/server/coordination";
import type { DonorInvitation, DonorProfile, Org } from "@/server/operations";
import { Access, useIdentity, useRemote } from "./session";
import { Notice, PageHeading, useConnectedWorkspace } from "./shell";
import { InstitutionOnboarding } from "./institution-onboarding";
import { DashboardBars, DashboardMetrics, InstitutionCharts } from "./dashboard-charts";
import { DonationInvitations } from "./donation-invitations";

type Workspace = "donor" | "volunteer" | "notifications" | "stock" | "organization" | "platform" | "profile";
const screens: Record<Workspace, { title: string; label: string; description: string; roles?: Role[] }> = {
  donor: { title: "Your donor workspace", label: "Donor access", description: "Manage your availability and decide when to receive invitations.", roles: ["donor"] },
  volunteer: { title: "Volunteer with RaktSetu", label: "Community access", description: "Register your interest in helping with local coordination.", roles: ["attendant", "donor"] },
  notifications: { title: "Donor invitations", label: "In-app notifications", description: "Respond to synthetic invitations from a blood bank coordinator.", roles: ["donor"] },
  stock: { title: "Blood centre stock", label: "Institutional workspace", description: "Timestamped sandbox observations. Confirm availability directly with the blood centre.", roles: ["hospital", "blood_bank", "org_admin"] },
  organization: { title: "Organization settings", label: "Institutional administration", description: "Manage staff permissions, outreach settings and the sandbox subscription.", roles: ["org_admin"] },
  platform: { title: "Institution access", label: "Platform administration", description: "Enable or suspend synthetic institutions and their staff access.", roles: ["platform_admin"] },
  profile: { title: "Your account and privacy", label: "Account settings", description: "Review your session and manage your sandbox data." },
};

export function WorkspacePage({ area }: { area: Workspace }) {
  const connected = useConnectedWorkspace();
  const identity = useIdentity();
  const screen = screens[area];
  const user = identity.user;
  return <section className="container page">
    {connected && (area === "donor" || area === "notifications") ? <PageHeading title="Donations"/>
      : <PageHeading {...screen} title={connected && area === "platform" ? "Admin dashboard" : screen.title}/>}
    <Access identity={identity} roles={screen.roles} next={area}>
      {user && <>
        {(!connected || area !== "donor" && area !== "notifications") && <div className="toolbar workspace-byline"><span className="muted">{user.name} · {roleLabels[user.role]}</span><Link className="text-link" href={connected ? "/workspace" : "/demo"}>{connected ? "My workspace" : "Switch demo role"}</Link></div>}
        {area === "donor" && <Donor/>}
        {area === "volunteer" && <Volunteer/>}
        {area === "notifications" && <Notifications/>}
        {area === "stock" && <InstitutionStock user={user}/>}
        {area === "organization" && <Organization/>}
        {area === "platform" && <Platform/>}
        {area === "profile" && <Profile user={user} reload={identity.reload}/>}
      </>}
    </Access>
  </section>;
}

function useAction(reload?: () => void) {
  const [feedback, setFeedback] = useState({ error: "", success: "" });
  const [busy, setBusy] = useState(false);
  return {
    busy, feedback,
    async save(path: string, value: unknown, success: string) {
      setBusy(true);
      setFeedback({ error: "", success: "" });
      try { await api(path, value); setFeedback({ error: "", success }); reload?.(); }
      catch (error) { setFeedback({ error: message(error), success: "" }); }
      finally { setBusy(false); }
    },
  };
}
function Feedback({ action }: { action: ReturnType<typeof useAction> }) {
  const { error, success } = action.feedback;
  return <>{error && <Notice bad>{error}</Notice>}{success && <Notice>{success}</Notice>}</>;
}

function Volunteer() {
  const data = useRemote<{ city: string | null }>("volunteer");
  const action = useAction(data.reload);
  return <div className="stack narrow">
    {data.loading && <p role="status">Loading your volunteer preferences…</p>}
    {data.error && <Notice bad>{data.error}</Notice>}<Feedback action={action}/>
    {data.data && <form key={data.data.city ?? "none"} className="panel stack" onSubmit={event => {
      event.preventDefault();
      void action.save("volunteer", { city: new FormData(event.currentTarget).get("city") }, "Volunteer interest saved.");
    }}>
      <label>City<input name="city" list="service-city-options" required minLength={2} maxLength={80} placeholder="e.g. Kochi, Chennai, Pune" defaultValue={data.data.city ?? ""}/></label>
      <datalist id="service-city-options">{cities.map(value => <option key={value} value={value}/>)}</datalist>
      <p className="muted">The sandbox records your interest. Staff access requires approval from an organization.</p>
      <div className="button-row"><button className="button primary" disabled={action.busy}>Save volunteer interest</button>{data.data.city && <button type="button" className="button outline" disabled={action.busy} onClick={() => void action.save("volunteer", { city: null }, "Volunteer interest withdrawn.")}>Withdraw interest</button>}</div>
    </form>}
  </div>;
}

function Donor() {
  const connected = useConnectedWorkspace();
  const data = useRemote<DonorProfile | null>("donor");
  const action = useAction(data.reload);
  const profile = data.data;
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void action.save("donor", { bloodGroup: form.get("group"), components: form.getAll("components"), city: form.get("city"),
      radius: Number(form.get("radius")), consent: form.get("consent") === "on", available: form.get("available") === "on" }, "Donor preferences saved.");
  }
  const preferences = <div className="stack">
    {data.loading && <p role="status">Loading donor preferences…</p>}{data.error && <Notice bad>{data.error}</Notice>}
    {data.data !== undefined && <form key={JSON.stringify(profile)} className="panel stack narrow" onSubmit={save}>
      <div className="panel-title"><HeartHandshake size={22}/><h2>Donation preferences</h2></div>
      <div className="fields">
        <label>Self-reported blood group<select name="group" required defaultValue={profile?.bloodGroup ?? ""}><option value="">Select group</option>{groups.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>City<input name="city" list="donor-city-options" required minLength={2} maxLength={80} placeholder="e.g. Kochi, Chennai, Pune" defaultValue={profile?.city ?? ""}/></label>
        <datalist id="donor-city-options">{cities.map(value => <option key={value} value={value}/>)}</datalist>
        <label>Maximum distance (km)<input name="radius" type="number" min={1} max={100} required defaultValue={profile?.radius ?? 20}/></label>
      </div>
      <fieldset><legend>Components you want to hear about</legend>{Object.entries(components).map(([key, value]) => <label className="checkbox" key={key}><input type="checkbox" name="components" value={key} defaultChecked={profile?.components.some(component => component === key)}/>{value}</label>)}</fieldset>
      <label className="checkbox"><input type="checkbox" name="consent" defaultChecked={profile?.consent}/>I opt in to donation invitations.</label>
      <label className="checkbox"><input type="checkbox" name="available" defaultChecked={profile?.available}/>I am available to receive invitations.</label>
      <p className="muted">A licensed blood centre determines donor eligibility. Supports compatible blood groups and any Indian city.</p>
      <button className="button primary fit" disabled={action.busy}>Save donor preferences</button><Feedback action={action}/>
    </form>}
  </div>;
  return <div className="stack">
    {connected ? <>
      <Notifications showPreferencesLink={false}/>
      <details className="panel donor-preferences" open={profile === null}><summary>Donation preferences</summary>{preferences}</details>
      <Link className="text-link fit" href="/profile">Account settings</Link>
    </> : <>
      <Link className="button outline fit" href="/notifications"><Bell size={17}/> Open donor invitations</Link>
      {preferences}
    </>}
  </div>;
}

function Notifications({ showPreferencesLink = true }: { showPreferencesLink?: boolean }) {
  const connected = useConnectedWorkspace();
  const data = useRemote<DonorInvitation[]>("donor/invitations");
  const action = useAction(data.reload);
  const next: Record<string, string[]> = {
    invited: ["interested", "accepted", "declined", "withdrawn"], interested: ["accepted", "declined", "withdrawn"],
    accepted: ["withdrawn"], scheduled: ["withdrawn"],
  };
  return <div className="stack">
    {showPreferencesLink && <Link className="text-link fit" href="/donor">Manage outreach preferences</Link>}
    {data.loading && <p role="status">Loading invitations…</p>}
    {data.error && <Notice bad>{data.error}</Notice>}<Feedback action={action}/>
    {connected && data.data && <DonationInvitations invitations={data.data} busy={action.busy}
      onRespond={(id, state) => void action.save("invitations/" + id, { state }, "Invitation updated.")}/>}
    {!connected && <section className="panel stack">{data.data?.length === 0 && <p>There are no invitations for this account.</p>}{data.data?.map(row => <article className="invitation stack" key={row.id}>
      <div className="toolbar"><strong>{row.bloodGroup} · {components[row.component]}</strong><span className="status-chip">{row.state.replaceAll("_", " ")}</span></div>
      <p>{row.hospital} · {row.city}</p><p className="muted">Deadline {dateLabel(row.deadline)} · {row.delivery === "simulated" ? "Simulated delivery" : row.delivery}</p>
      <div className="button-row">{next[row.state]?.map(value => <button key={value} className="button outline compact" disabled={action.busy} onClick={() => void action.save("invitations/" + row.id, { state: value }, "Invitation updated.")}>{({ interested: "Interested", accepted: "Accept", declined: "Decline", withdrawn: "Withdraw" } as Record<string, string>)[value]}</button>)}</div>
    </article>)}</section>}
  </div>;
}

export function InstitutionStock({ user, embedded = false }: { user: Identity; embedded?: boolean }) {
  const connected = useConnectedWorkspace();
  const data = useRemote<StockObservation[]>("stock");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const action = useAction(data.reload);
  const fresh = (data.data ?? []).filter(row => !row.stale && row.units !== null && Date.parse(row.observedAt) + stockFreshnessMs > now);
  const componentsObserved = [...new Set(fresh.map(row => row.component))];
  return <div className="stack">
    <div className="button-row">{!embedded && <Link className="text-link fit" href="/institution">Open coordination dashboard</Link>}<button className="button outline compact" onClick={data.reload}>Refresh observations</button></div><Feedback action={action}/>
    {data.error && <Notice bad>{data.error}</Notice>}
    {data.loading && <p role="status">Loading stock observations…</p>}
    {connected && data.data && <div className="stack">
      <DashboardMetrics items={[
        { label: "Current observations", value: fresh.length }, { label: "Stale observations", value: data.data.length - fresh.length },
        { label: "Blood groups observed", value: new Set(fresh.map(row => row.bloodGroup)).size }, { label: "Components observed", value: componentsObserved.length },
      ]}/>
      <div className="dashboard-charts">
        <DashboardBars title="Observed red cell units" tone="rose" points={fresh.filter(row => row.component === "red_cells").map(row => ({ label: row.bloodGroup, value: row.units! }))}/>
        <DashboardBars title="Current observations by component" tone="indigo" points={componentsObserved.map(component => ({
          label: components[component], value: fresh.filter(row => row.component === component).length,
        }))}/>
      </div>
    </div>}
    <section className="panel stack">{data.data?.length === 0 && <p>No stock observations recorded.</p>}
      {data.data?.map(row => {
        const stale = row.stale || Date.parse(row.observedAt) + stockFreshnessMs <= now;
        return <article key={row.bloodGroup + row.component} className="invitation stack">
        <div className="toolbar"><strong>{row.bloodGroup} · {components[row.component]}</strong><span className="status-chip">{stale ? "Stale observation" : "Unconfirmed observation"}</span></div>
        <p>{stale ? "Quantity withheld pending a fresh observation" : row.units + " observed"} · {row.hospital}</p><p className="muted">{row.source} · {dateLabel(row.observedAt)}</p>
        {row.contact && <a href={"tel:" + row.contact} className="text-link">Call blood centre</a>}
      </article>; })}
    </section>
    {user.role === "blood_bank" && <form className="panel stack narrow" onSubmit={e => {
      e.preventDefault(); const form = new FormData(e.currentTarget);
      void action.save("stock", { bloodGroup: form.get("group"), component: form.get("component"), units: Number(form.get("units")) }, "Sandbox stock observation saved.");
    }}><div className="panel-title"><Droplet size={20}/><h2>Record stock observation</h2></div><div className="fields">
      <label>Blood group<select name="group">{groups.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Component<select name="component">{Object.entries(components).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <label>Units observed<input name="units" min={0} max={999} type="number" required/></label>
    </div><button className="button primary fit" disabled={action.busy}>Save observation</button></form>}
  </div>;
}

type OrganizationData = { org: Org; staff: { id: string; name: string; role: Role; active: boolean }[]; history: { action: string; createdAt: string }[] };
const plans = { community: "Community · Free", starter: "Institution Starter · ₹2,999/month", pro: "Institution Pro · ₹7,999/month", enterprise: "Enterprise · Contract pricing" };

function Organization() {
  const data = useRemote<OrganizationData>("organization");
  const action = useAction(data.reload);
  const org = data.data?.org;
  return <div className="stack">
    <div className="button-row"><Link className="text-link" href="/institution">Open coordination dashboard</Link><a className="text-link" href="#subscription">Subscription</a></div>
    {data.loading && <p role="status">Loading organization settings…</p>}{data.error && <Notice bad>{data.error}</Notice>}<Feedback action={action}/>
    {org && <form id="subscription" className="panel stack" key={JSON.stringify(org)} onSubmit={e => {
      e.preventDefault(); const form = new FormData(e.currentTarget);
      void action.save("organization", { plan: form.get("plan"), sponsorship: form.get("sponsorship"), outreach: form.get("outreach") === "on", expiresAt: deadlineFromIst(String(form.get("expiresAt") ?? "")) }, "Sandbox organization settings saved.");
    }}>
      <h2>{org.name}</h2>
      <div className="fields"><label>Illustrative subscription<select name="plan" defaultValue={org.plan}>{Object.entries(plans).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label><label>Plan expiration (IST)<input type="datetime-local" name="expiresAt" defaultValue={istInput(org.expiresAt)}/></label><label>Sponsorship details<input name="sponsorship" maxLength={120} defaultValue={org.sponsorship ?? ""}/></label></div>
      <p className="muted">Illustrative pricing. This workspace has no payment provider. Family and donor services remain free.</p>
      <label className="checkbox"><input type="checkbox" name="outreach" defaultChecked={org.outreach}/>Enable simulated donor outreach</label>
      <div className="button-row"><button className="button primary" disabled={action.busy}>Save organization settings</button>{hasEntitlement(org.plan, org.expiresAt) && <Link href="/api/institution/export" download prefetch={false} className="text-link">Export metrics CSV</Link>}</div>
    </form>}
    {data.data && <>
      <section className="panel stack"><h2>Staff permissions</h2>{data.data.staff.map(staff => staff.role === "org_admin" ? <p key={staff.id}>{staff.name} · Administrator</p> :
        <form className="staff-row" key={staff.id + staff.role + String(staff.active)} onSubmit={e => {
          e.preventDefault(); const form = new FormData(e.currentTarget);
          void action.save("organization/staff", { id: staff.id, role: form.get("role"), active: form.get("active") === "on" }, "Staff permissions updated. Existing sessions were revoked.");
        }}><strong>{staff.name}</strong><label><span className="sr-only">{staff.name} role</span><select name="role" defaultValue={staff.role}><option value="hospital">Hospital coordinator</option><option value="blood_bank">Blood bank coordinator</option><option value="volunteer">Volunteer coordinator</option></select></label><label className="checkbox"><input type="checkbox" name="active" defaultChecked={staff.active}/>Active</label><button className="button outline compact" disabled={action.busy}>Save permissions</button></form>)}</section>
      <section className="panel stack"><h2>Audit history</h2>{!data.data.history.length && <p className="muted">No activity recorded yet.</p>}{data.data.history.map((item, index) => <div key={item.createdAt + index} className="toolbar"><strong>{item.action.replaceAll("_", " ")}</strong><span className="muted">{dateLabel(item.createdAt)}</span></div>)}</section>
    </>}
  </div>;
}

function Platform() {
  const connected = useConnectedWorkspace();
  const data = useRemote<Org[]>("platform");
  const action = useAction(data.reload);
  const [search, setSearch] = useState("");
  const [access, setAccess] = useState("");
  const institutions = data.data ?? [];
  const matches = institutions.filter(org => {
    if (access === "unverified") return org.verified === false || org.staffCount === 0;
    return (!access || (access === "active") === org.active)
      && (org.name + " " + org.city).toLowerCase().includes(search.trim().toLowerCase());
  });
  return <div className="stack">
    {data.loading && <p role="status">Loading institutions…</p>}{data.error && <Notice bad>{data.error}</Notice>}<Feedback action={action}/>
    {connected && <>
      <nav className="dashboard-options" aria-label="Administrator actions"><a className="button outline" href="#institutions">Manage institutions</a><a className="button outline" href="#onboarding">Onboard and invite staff</a><button className="button outline" type="button" onClick={data.reload}>Refresh</button></nav>
      {data.data && <InstitutionCharts institutions={institutions}/>}
    </>}
    <section className="panel stack" id="institutions"><h2>{connected ? "Institutions" : "Sandbox institutions"}</h2>
      {connected && institutions.length > 0 && <div className="fields">
        <label>Find institution<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or city"/></label>
        <label>Access status<select value={access} onChange={event => setAccess(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="unverified">Unverified / needs staff</option></select></label>
      </div>}
      {data.data?.length === 0 ? <p>No institutions registered.</p> : data.data && !matches.length && <p>No matching institutions.</p>}
      {matches.map(org => <div className="toolbar invitation" key={org.id}><span><strong>{org.name}</strong><small>{org.city} · {org.active ? "Active" : "Suspended"}{org.verified === false ? " · External unverified" : ""}{typeof org.staffCount === "number" && org.staffCount === 0 ? " · Needs staff invite" : ""}</small></span><button className="button outline" disabled={action.busy} onClick={() => {
      if (!org.active || window.confirm("Suspend this institution and revoke staff sessions?")) void action.save("platform/" + org.id, { active: !org.active }, "Institution access updated.");
    }}>{org.active ? "Suspend institution" : "Enable institution"}</button></div>)}</section>
    {connected && <div id="onboarding"><InstitutionOnboarding institutions={institutions} reload={data.reload}/></div>}
    <button className="button outline fit" disabled={action.busy} onClick={() => void action.save("maintenance", {}, "Expiry and simulated notification maintenance completed.")}>Run sandbox maintenance</button>
  </div>;
}

function Profile({ user, reload }: { user: Identity; reload: () => void }) {
  const connected = useConnectedWorkspace();
  const action = useAction(() => {
    try { sessionStorage.removeItem(draftCacheKey); } catch {}
    reload();
  });
  return <div className="stack narrow"><section className="panel stack"><div className="panel-title"><CircleUserRound size={21}/><h2>{user.name}</h2></div>{connected && user.role === "attendant" ? <p>Requester access uses a one-time code.</p> : <><p>{user.email}</p><p className="muted">Contact status: {user.contactVerified ? "verified" : "unverified"}</p></>}<button className="button outline fit" disabled={action.busy} onClick={() => void action.save("auth/logout", {}, "Signed out.")}>Sign out</button></section>
    <section className="panel stack"><div className="panel-title"><LockKeyhole size={21}/><h2>Privacy controls</h2></div><p>RaktSetu stores the minimum request details and an operational audit trail. Use synthetic details for all sandbox activity.</p>{["attendant", "donor"].includes(user.role) && !user.email.endsWith("@raktsetu-demo.invalid") && <form className="stack" onSubmit={e => {
      e.preventDefault(); const form = new FormData(e.currentTarget);
      void action.save("me/delete", { confirm: form.get("confirm") }, "Account deleted.");
    }}><label>Type DELETE to anonymize your account<input name="confirm" required pattern="DELETE"/></label><button className="button danger fit" disabled={action.busy}>Delete account</button></form>}<Feedback action={action}/></section></div>;
}
