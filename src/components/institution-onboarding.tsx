"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, message } from "@/lib/client";
import { cities, dateLabel } from "@/lib/domain";
import type { Org } from "@/server/operations";
import { Notice } from "./shell";

type Invitation = { code: string; expiresAt: string; email: string };

export function InstitutionOnboarding({ institutions, reload }: { institutions: Org[]; reload: () => void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [invitation, setInvitation] = useState<Invitation>();
  const active = institutions.filter(org => org.active);

  async function addInstitution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError("");
    setStatus("");
    setBusy("institution");
    try {
      await api("platform/institutions", {
        name: data.get("name"), city: data.get("city"), latitude: Number(data.get("latitude")),
        longitude: Number(data.get("longitude")),
        aliases: String(data.get("aliases")).split(",").map(value => value.trim()).filter(Boolean),
      });
      form.reset();
      setStatus("Institution added to the requester directory.");
      reload();
    } catch (reason) {
      setError(message(reason));
    } finally { setBusy(""); }
  }

  async function issueInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email")).trim().toLowerCase();
    setError("");
    setStatus("");
    setInvitation(undefined);
    setBusy("invite");
    try {
      const result = await api<{ code: string; expiresAt: string }>("platform/invite", {
        email, orgId: data.get("orgId"), role: data.get("role"),
      });
      setInvitation({ ...result, email });
      form.reset();
    } catch (reason) {
      setError(message(reason));
    } finally { setBusy(""); }
  }

  return <>
    {error && <Notice bad>{error}</Notice>}
    {status && <Notice>{status}</Notice>}
    <div className="institution-onboarding">
      <form className="panel stack" onSubmit={addInstitution}>
        <h2>Add a training institution</h2>
        <label>Institution name<input name="name" required minLength={3} maxLength={100}/></label>
        <label>City<select name="city" required defaultValue=""><option value="" disabled>Select a city</option>{cities.map(city => <option key={city}>{city}</option>)}</select></label>
        <div className="coordinate-fields">
          <label>Latitude<input name="latitude" type="number" min={-90} max={90} step="any" required/></label>
          <label>Longitude<input name="longitude" type="number" min={-180} max={180} step="any" required/></label>
        </div>
        <label>Alternate names, separated by commas<input name="aliases" maxLength={500}/></label>
        <button className="button primary fit" disabled={Boolean(busy)}>{busy === "institution" ? "Adding…" : "Add institution"}</button>
      </form>
      <form className="panel stack" onSubmit={issueInvitation}>
        <h2>Invite institution staff</h2>
        <label>Staff email<input name="email" type="email" required maxLength={150} autoComplete="off"/></label>
        <label>Institution<select name="orgId" required defaultValue=""><option value="" disabled>Select an institution</option>{active.map(org => <option key={org.id} value={org.id}>{org.name} · {org.city}</option>)}</select></label>
        <label>Staff role<select name="role"><option value="hospital">Hospital verifier</option><option value="blood_bank">Blood centre coordinator</option><option value="org_admin">Institution administrator</option></select></label>
        <button className="button primary fit" disabled={Boolean(busy) || active.length === 0}>{busy === "invite" ? "Creating…" : "Create invitation"}</button>
        {active.length === 0 && <p className="muted">Add an active institution to issue staff invitations.</p>}
      </form>
    </div>
    {invitation && <section className="panel stack invitation-code" aria-label="New staff invitation">
      <h2>Invitation for {invitation.email}</h2>
      <p>Send this code privately to the recipient and direct them to <Link href="/signin?mode=invite">Accept a staff invitation</Link>. It expires at {dateLabel(invitation.expiresAt)}.</p>
      <label>Single-use invitation code<input readOnly value={invitation.code} onFocus={event => event.currentTarget.select()}/></label>
    </section>}
  </>;
}
