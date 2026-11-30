"use client";

import { useState } from "react";
import { Check, Clock3, MapPin, X } from "lucide-react";
import { components, dateLabel } from "@/lib/domain";

export type DonationInvitation = {
  id: string; hospital: string; city: string; bloodGroup: string; component: keyof typeof components;
  deadline: string; state: string;
};
export type DonationResponse = "accepted" | "declined" | "withdrawn";

const stateLabel: Record<string, string> = { invited: "Needs response", interested: "Interested", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn", scheduled: "Scheduled", donation_confirmed: "Donation confirmed", attended: "Attended", closed: "Closed" };

export function DonationInvitations({ invitations, busy = false, onRespond }: {
  invitations: DonationInvitation[]; busy?: boolean; onRespond: (id: string, response: DonationResponse) => void;
}) {
  const [location, setLocation] = useState("");
  const [filter, setFilter] = useState("");
  const sites = [...new Set(invitations.map(row => row.hospital + " · " + row.city))].sort();
  const locations = invitations.filter(row => !location || row.hospital + " · " + row.city === location);
  const visible = locations.filter(row => !filter || (filter === "invited" ? ["invited", "interested"].includes(row.state) : row.state === filter));
  return <section className="stack" aria-label="Donation invitations">
    <div className="toolbar"><h2>Invitations</h2><span className="status-chip">{invitations.filter(row => ["invited", "interested"].includes(row.state)).length} awaiting reply</span></div>
    {invitations.length > 0 && <div className="panel fields invitation-filters">
      <label>Donation location<select value={location} onChange={event => setLocation(event.target.value)}><option value="">All locations</option>{sites.map(site => <option key={site}>{site}</option>)}</select></label>
      <label>Invitation status<select value={filter} onChange={event => setFilter(event.target.value)}><option value="">All statuses</option><option value="invited">Needs response</option><option value="accepted">Accepted</option><option value="declined">Declined</option></select></label>
    </div>}
    {visible.length === 0 && <p className="panel muted">{invitations.length === 0 ? "There are no invitations for this account." : "No invitations match these filters."}</p>}
    <div className="donation-cards">{visible.map(row => {
      const canReply = ["invited", "interested"].includes(row.state);
      return <article className="panel donation-card stack" key={row.id} aria-label={"Invitation at " + row.hospital}>
        <div className="toolbar"><span className="donation-group">{row.bloodGroup}</span><span className="status-chip" data-state={row.state}>{stateLabel[row.state] ?? row.state}</span></div>
        <h3>{row.hospital}</h3>
        <p className="donation-place"><MapPin size={16} aria-hidden="true"/>{row.city} · {components[row.component]}</p>
        <p className="donation-place"><Clock3 size={16} aria-hidden="true"/>Needed by {dateLabel(row.deadline)}</p>
        {canReply && <div className="button-row">
          <button className="button primary compact" type="button" disabled={busy} onClick={() => onRespond(row.id, "accepted")}><Check size={15} aria-hidden="true"/>Accept</button>
          <button className="button outline compact" type="button" disabled={busy} onClick={() => onRespond(row.id, "declined")}><X size={15} aria-hidden="true"/>Decline</button>
        </div>}
        {["accepted", "scheduled"].includes(row.state) && <button className="button outline compact fit" type="button" disabled={busy} onClick={() => onRespond(row.id, "withdrawn")}>Withdraw</button>}
      </article>;
    })}</div>
    {invitations.length > 0 && <p className="muted">A blood centre confirms eligibility and appointment details.</p>}
  </section>;
}
