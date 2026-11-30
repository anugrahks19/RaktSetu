"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownToLine, ClipboardList, Droplet, History, Plus } from "lucide-react";
import { cities, statuses, terminal, type Status } from "@/lib/domain";
import { DashboardBars, DashboardMetrics, InstitutionCharts } from "./dashboard-charts";
import { DonationInvitations, type DonationInvitation, type DonationResponse } from "./donation-invitations";
import { Notice } from "./shell";

export type TrainingSite = { id: string; name: string; city: string; active: boolean; outreach: boolean };
export const trainingSites: TrainingSite[] = [
  { id: "anvaya", name: "Anvaya Hospital", city: "Kochi", active: true, outreach: true },
  { id: "kochi-centre", name: "Kochi Blood Centre", city: "Kochi", active: true, outreach: true },
  { id: "dayal", name: "Dayal Hospital", city: "Bengaluru", active: true, outreach: false },
  { id: "sahyadri", name: "Sahyadri Blood Centre", city: "Mumbai", active: false, outreach: false },
  { id: "malabar", name: "Malabar Medical Centre", city: "Kochi", active: true, outreach: true },
  { id: "kanaka", name: "Kanaka Hospital", city: "Bengaluru", active: true, outreach: true },
  { id: "harbour", name: "Harbour Medical Centre", city: "Kochi", active: true, outreach: false },
  { id: "nalanda", name: "Nalanda Hospital", city: "New Delhi", active: true, outreach: false },
  { id: "pallavi", name: "Pallavi Care Centre", city: "Thiruvananthapuram", active: false, outreach: false },
];

export const linkedInvitation = "family-request";
const localDeadline = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
export function createTrainingInvitations(requestDeadline: string): DonationInvitation[] {
  return [
    { id: linkedInvitation, hospital: "Anvaya Hospital", city: "Kochi", bloodGroup: "B+", component: "red_cells", deadline: requestDeadline, state: "invited" },
    { id: "kochi", hospital: "Kochi Blood Centre", city: "Kochi", bloodGroup: "B+", component: "red_cells", deadline: localDeadline(50), state: "invited" },
    { id: "harbour", hospital: "Harbour Medical Centre", city: "Kochi", bloodGroup: "B+", component: "red_cells", deadline: localDeadline(78), state: "invited" },
    { id: "dayal", hospital: "Dayal Hospital", city: "Bengaluru", bloodGroup: "B+", component: "red_cells", deadline: localDeadline(100), state: "invited" },
    { id: "malabar", hospital: "Malabar Medical Centre", city: "Kochi", bloodGroup: "B+", component: "plasma", deadline: localDeadline(120), state: "invited" },
    { id: "kanaka", hospital: "Kanaka Hospital", city: "Bengaluru", bloodGroup: "B+", component: "red_cells", deadline: localDeadline(128), state: "scheduled" },
    { id: "nalanda", hospital: "Nalanda Hospital", city: "New Delhi", bloodGroup: "B+", component: "platelets", deadline: localDeadline(144), state: "declined" },
  ];
}

export function TrainingDonorDashboard({ invitations, respond }: {
  invitations: DonationInvitation[]; respond: (id: string, reply: DonationResponse) => void;
}) {
  return <div className="stack">
    <p className="muted">Aarav Menon · B+ · Kochi</p>
    <DonationInvitations invitations={invitations} onRespond={respond}/>
  </div>;
}

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const sampleRequests = [
  { day: 0, state: "fulfilled" }, { day: 0, state: "cancelled" }, { day: 1, state: "fulfilled" },
  { day: 2, state: "coordinating" }, { day: 2, state: "fulfilled" }, { day: 2, state: "fulfilled" },
  { day: 3, state: "fulfilled" }, { day: 4, state: "checking_availability" }, { day: 4, state: "verified" },
  { day: 4, state: "fulfilled" }, { day: 5, state: "awaiting_clinical" }, { day: 5, state: "partial" }, { day: 6, state: "awaiting_clinical" },
  { day: 0, state: "fulfilled" }, { day: 1, state: "fulfilled" }, { day: 1, state: "expired" }, { day: 2, state: "fulfilled" },
  { day: 3, state: "rejected" }, { day: 3, state: "fulfilled" }, { day: 4, state: "fulfilled" }, { day: 5, state: "verified" },
  { day: 5, state: "fulfilled" }, { day: 6, state: "coordinating" }, { day: 6, state: "awaiting_clinical" },
] satisfies { day: number; state: Status }[];

export function TrainingStaffDashboard({ status, fulfilled, invitations, children, history }: {
  status: Status; fulfilled: number;
  invitations: DonationInvitation[]; children: ReactNode; history: ReactNode;
}) {
  const cases = [...sampleRequests, { day: 6, state: status }];
  const open = cases.filter(row => !terminal.includes(row.state)).length;
  const accepted = invitations.filter(row => row.state === "accepted").length;
  const linkedResponse = invitations.find(row => row.id === linkedInvitation)?.state;
  const awaiting = cases.filter(row => row.state === "awaiting_clinical").length;
  const stock = [
    { label: "O+", value: 8 }, { label: "A+", value: 6 }, { label: "B+", value: 3 - fulfilled },
    { label: "AB+", value: 2 }, { label: "O−", value: 1 }, { label: "A−", value: 2 },
  ];
  return <div className="stack">
    <nav className="dashboard-options" aria-label="Institution dashboards">
      <a className="button outline" href="#training-request"><ClipboardList size={17}/>Current request</a>
      <a className="button outline" href="#training-stock"><Droplet size={17}/>Stock and donors</a>
      <a className="button outline" href="#training-activity"><History size={17}/>Activity</a>
    </nav>
    <div id="training-request">{children}</div>
      <DashboardMetrics items={[
        { label: "Requests this week", value: cases.length }, { label: "Awaiting verification", value: awaiting },
        { label: "Active requests", value: open }, { label: "Fulfilled", value: cases.filter(row => row.state === "fulfilled").length },
      ]}/>
      <div className="dashboard-charts">
        <DashboardBars title="Request volume by day" vertical points={weekdays.map((label, day) => ({ label, value: cases.filter(row => row.day === day).length }))}/>
        <DashboardBars title="Request status" tone="indigo" points={([...new Set(cases.map(row => row.state))]).map(state => ({
          label: statuses[state], value: cases.filter(row => row.state === state).length,
        }))}/>
      </div>
    <section id="training-stock" aria-labelledby="sample-stock-title" className="stack">
      <h2 id="sample-stock-title">Stock and donors</h2>
      <DashboardMetrics items={[
        { label: "Observed red cell units", value: stock.reduce((sum, row) => sum + row.value, 0) },
        { label: "B+ observed", value: 3 - fulfilled }, { label: "Accepted invitations", value: accepted },
        { label: "Units fulfilled on current request", value: fulfilled, detail: "2 requested" },
      ]}/>
      <div className="dashboard-charts">
        <DashboardBars title="Red cell stock by blood group" points={stock} tone="indigo" vertical/>
        <DashboardBars title="Donor invitation responses" tone="teal" points={["invited", "accepted", "declined", "withdrawn", "closed"].map(state => ({
          label: state === "invited" ? "Awaiting reply" : state[0].toUpperCase() + state.slice(1),
          value: invitations.filter(row => row.state === state).length,
        }))}/>
      </div>
      <section className="panel stack" aria-label="Donors for the current request">
        <h2>Donors for the current request</h2>
        <div className="toolbar"><strong>Aarav Menon</strong><span className="status-chip">{linkedResponse ? linkedResponse.replace(/^./, letter => letter.toUpperCase()) : "Available for outreach"}</span></div>
        <div className="toolbar"><strong>Meera Nair</strong><span className="status-chip">{terminal.includes(status) ? "Closed" : linkedResponse ? "Awaiting reply" : "Available for outreach"}</span></div>
      </section>
    </section>
    <section className="panel stack" aria-label="Other requests">
      <h2>Recent requests</h2>
      {[
        ["REQ-4112", "O+ · 3 units", "Verified", "Dayal Hospital"],
        ["REQ-4111", "AB+ · 2 units", "Awaiting verification", "Harbour Medical Centre"],
        ["REQ-4109", "A− · 1 unit", "Fulfilled", "Kanaka Hospital"],
        ["REQ-4108", "O− · 2 units", "Coordinating", "Anvaya Hospital"],
        ["REQ-4106", "A+ · 4 units", "Expired", "Malabar Medical Centre"],
      ].map(([id, amount, state, site]) => <div className="toolbar invitation" key={id}><span><strong>{id} · {amount}</strong><small>{site}</small></span><span className="status-chip">{state}</span></div>)}
    </section>
    <div id="training-activity">{history}</div>
  </div>;
}

export function TrainingPlatformDashboard({ sites, add, toggle, activity }: {
  sites: TrainingSite[]; add: (name: string, city: string) => void; toggle: (site: TrainingSite) => void; activity: string[];
}) {
  const [tab, setTab] = useState<"overview" | "institutions" | "activity">("overview");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const matches = sites.filter(site => (!filter || (filter === "active") === site.active) && (site.name + " " + site.city).toLowerCase().includes(search.trim().toLowerCase()));
  function addSite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name")).trim();
    const city = String(data.get("city"));
    if (name.length < 3 || sites.some(site => site.name.toLowerCase() === name.toLowerCase())) {
      setError("Enter a unique institution name with at least three characters.");
      return;
    }
    add(name, city);
    setError("");
    form.reset();
  }
  function download() {
    const rows = sites.map(site => [site.name, site.city, site.active ? "Active" : "Suspended"]);
    const csv = [["Institution", "City", "Access"], ...rows].map(row => row.map(value => {
      const content = /^[=+@-]/u.test(value) ? "'" + value : value;
      return '"' + content.replaceAll('"', '""') + '"';
    }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "raktsetu-training-institutions.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="stack">
    <nav className="dashboard-options" aria-label="Administration views">
      {(["overview", "institutions", "activity"] as const).map(value => <button type="button" key={value} className="button outline" aria-pressed={tab === value} onClick={() => setTab(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}
      <button type="button" className="button outline" onClick={download}><ArrowDownToLine size={16}/>Export institutions</button>
    </nav>
    {tab === "overview" && <InstitutionCharts institutions={sites}/>}
    {tab === "activity" && <section className="panel stack"><h2>Access activity</h2>
      {activity.length ? <ul className="demo-history">{activity.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p className="muted">Institution access changes appear here.</p>}
    </section>}
    {(tab === "overview" || tab === "institutions") && <div className="admin-actions-grid">
      <section className="panel stack"><h2>Institutions</h2><div className="fields">
        <label>Find institution<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or city"/></label>
        <label>Access status<select value={filter} onChange={event => setFilter(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
      </div>
      {matches.length === 0 && <p className="muted">No matching institutions.</p>}
      {matches.map(site => <article className="toolbar invitation" aria-label={site.name} key={site.id}>
        <span><strong>{site.name}</strong><small>{site.city} · {site.active ? "Active" : "Suspended"}</small></span>
        <button type="button" className="button outline compact" onClick={() => toggle(site)}>{site.active ? "Suspend institution" : "Enable institution"}</button>
      </article>)}</section>
      <form className="panel stack" onSubmit={addSite}>
        <h2>Add institution</h2>
        <label>Institution name<input name="name" required minLength={3} maxLength={100}/></label>
        <label>City<input name="city" list="training-cities" required minLength={2} maxLength={80} placeholder="e.g. Kochi, Chennai, Pune"/></label>
        <datalist id="training-cities">{cities.map(city => <option key={city} value={city}/>)}</datalist>
        <button className="button primary fit"><Plus size={16}/>Add institution</button>
        {error && <Notice bad>{error}</Notice>}
      </form>
    </div>}
  </div>;
}
