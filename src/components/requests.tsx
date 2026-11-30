
"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ClipboardList, Droplet, History, Link2, ShieldCheck, Volume2 } from "lucide-react";
import { api, message, timeoutSignal } from "@/lib/client";
import { isAndroidApp, openAndroidAction } from "@/lib/android";
import { canTransition, components, dateLabel, deadlineFromIst, groups, hasEntitlement, istInput, roleLabels, statuses, type Identity, type PublicRequest, type RequestRecord, type Status } from "@/lib/domain";
import type { Metrics, Org } from "@/server/operations";
import { Access, useIdentity, useRemote } from "./session";
import { Notice, PageHeading, useConnectedWorkspace } from "./shell";
import { CoordinationCharts } from "./dashboard-charts";
import { InstitutionStock } from "./workspaces";

const eventLabels: Record<string, string> = {
  submitted: "Request submitted", verify: "Hospital verified the requisition", reject: "Hospital rejected verification",
  cancel: "Request cancelled", expired: "Request expired", check: "Availability check started",
  invite: "Donor coordination started", invite_no_candidates: "No donor invitations queued", fulfill: "Institution recorded fulfilled units", edit: "Attendant reviewed and updated details",
  share_created: "Share link created", share_revoked: "Share link revoked",
};

export function StatusChip({ status }: { status: Status }) {
  return <span className={"status-chip status-" + status}><i/>{statuses[status]}</span>;
}

type Detail = { request: RequestRecord; events: { action: string; createdAt: string }[]; shareActive: boolean; possibleDuplicates: number; responses: { id: string; name: string; state: string }[] };

export function RequestDirectory({ staff = false }: { staff?: boolean }) {
  const identity = useIdentity();
  const connected = useConnectedWorkspace();
  return <section className="container page">
    <PageHeading label={connected ? undefined : staff ? "Institutional workspace" : "Family workspace"} title={staff ? connected ? "Institution dashboard" : "Coordination dashboard" : connected ? "Your requests" : "Track your requests"}
      description={staff ? "Review requisitions, active coordination and verified institutional outcomes." : "See each request’s latest verification and fulfillment status."}/>
    <Access identity={identity} roles={staff ? ["hospital", "blood_bank", "volunteer", "org_admin"] : ["attendant"]} next={staff ? "institution" : "requests"}>
      {identity.user && <RequestList user={identity.user} staff={staff}/>}
    </Access>
  </section>;
}

function RequestList({ user, staff }: { user: Identity; staff: boolean }) {
  const connected = useConnectedWorkspace();
  const [page, setPage] = useState(0);
  const [dates, setDates] = useState({ from: "", to: "" });
  const [urgent, setUrgent] = useState(false);
  const filter = new URLSearchParams();
  if (dates.from) filter.set("from", deadlineFromIst(dates.from + "T00:00") ?? "");
  if (dates.to) {
    const end = deadlineFromIst(dates.to + "T00:00");
    if (end) filter.set("to", new Date(Date.parse(end) + 86_400_000).toISOString());
  }
  const query = filter.toString();
  const data = useRemote<RequestRecord[]>("requests?page=" + page + "&urgent=" + urgent + "&" + query);
  const stats = useRemote<Metrics>(staff && user.role !== "volunteer" ? "institution/metrics?" + query : null);
  const org = useRemote<{ org: Org }>(user.role === "org_admin" ? "organization" : null).data?.org;
  const rows = data.data;

  return <div className="stack">
    <div className="toolbar"><span className="muted">{user.name} · {roleLabels[user.role]}</span><div className="button-row">
      {staff ? <>
        {user.role !== "volunteer" && <Link className="button outline" href={connected ? "#institution-stock" : "/stock"}>Blood stock</Link>}
        {user.role === "org_admin" && <Link className="button outline" href="/organization">Organization settings</Link>}
      </> : <Link className="button primary" href={connected ? "/request/new?mode=voice" : "/"}><Droplet size={16}/> Create a request</Link>}
      <Link className="text-link" href={connected ? "/workspace" : "/demo"}>{connected ? "My workspace" : "Switch demo role"}</Link></div>
    </div>
    {staff && <form className="panel button-row filter-panel" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setDates({ from: String(values.get("from") ?? ""), to: String(values.get("to") ?? "") });
      setPage(0);
    }}><label>Created from<input name="from" type="date"/></label><label>Through<input name="to" type="date"/></label><button className="button outline">Apply dates</button>{org && hasEntitlement(org.plan, org.expiresAt) && <Link prefetch={false} download href={"/api/institution/export?" + query} className="text-link">Export metrics CSV</Link>}</form>}
    {stats.error && <Notice bad>{stats.error}</Notice>}
    {stats.data && <MetricTiles data={stats.data}/>}
    {connected && stats.data && <CoordinationCharts data={stats.data} bloodCentre={user.role === "blood_bank"}/>}
    <section className="panel stack">
      <div className="toolbar"><div className="panel-title"><ClipboardList size={20}/><h2>{urgent ? "Urgent requests" : "Requests"}</h2></div><div className="button-row">{staff && user.role !== "volunteer" && <button type="button" className="button compact outline" aria-pressed={urgent} onClick={() => { setUrgent(!urgent); setPage(0); }}>{urgent ? "Show all" : "Show urgent"}</button>}<button className="button compact outline" onClick={() => { data.reload(); stats.reload(); }}>Refresh</button></div></div>
      {data.loading && <p role="status" className="muted">Loading requests…</p>}
      {data.error && <Notice bad>{data.error}</Notice>}
      {rows?.length === 0 && !data.loading && <p className="muted">No requests to show.</p>}
      {rows?.map(record => {
        const details = user.role === "volunteer" ? record.hospital : record.bloodGroup + " · " + components[record.component];
        return <div key={record.id} className="request-row"><span className="shortcut-icon"><Droplet size={20}/></span><span><strong>{details}</strong><small>{user.role !== "volunteer" && record.hospital + " · "}{dateLabel(record.createdAt)}</small></span><StatusChip status={record.status}/>{user.role !== "volunteer" && <Link className="text-link" href={"/requests/" + record.id}>Open<span className="sr-only"> {details}</span><ArrowRight size={16}/></Link>}</div>;
      })}
      <div className="button-row"><button className="button compact outline" onClick={() => setPage(page - 1)} disabled={!page || data.loading}>Previous</button><span className="muted">Page {page + 1}</span><button className="button compact outline" onClick={() => setPage(page + 1)} disabled={data.data?.length !== 20 || data.loading}>Next</button></div>
    </section>
    {connected && staff && user.role !== "volunteer" && <section className="stack" id="institution-stock" aria-label="Blood stock">
      <h2>Blood stock</h2><InstitutionStock user={user} embedded/>
    </section>}
  </div>;
}

function MetricTiles({ data }: { data: Metrics }) {
  const percent = (numerator: number, total: number) => total ? Math.round(numerator / total * 100) + "%" : "—";
  return <div className="metrics">{[
    ["Requests", data.total], ["Active", data.active], ["Awaiting verification", data.awaiting], ["Urgent", data.urgent],
    ["Verified", data.verified], ["Confirmed fulfillment", percent(data.fulfilled, data.total)], ["Median verification", data.medianVerify === null ? "—" : data.medianVerify + " min"],
    ["Median fulfillment", data.medianFulfill === null ? "—" : data.medianFulfill + " min"], ["Duplicate flags", data.duplicates], ["Donor response rate", percent(data.donorResponses, data.invites)],
  ].map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>;
}

export function RequestDetails({ id }: { id: string }) {
  const identity = useIdentity();
  const allowed = identity.user && ["attendant", "hospital", "blood_bank", "org_admin"].includes(identity.user.role);
  const data = useRemote<Detail>(allowed ? "requests/" + id : null);
  return <section className="container page">
    <Link className="text-link back" href={identity.user?.orgId ? "/institution" : "/requests"}><ArrowLeft size={16}/> All requests</Link>
    <PageHeading label="Request tracking" title="Blood request" description={"Request " + id.slice(0, 8).toUpperCase()}/>
    <Access identity={identity} roles={["attendant", "hospital", "blood_bank", "org_admin"]} next={"request:" + id}>
      {data.loading && <p role="status" className="muted">Loading request…</p>}
      {data.error && <Notice bad>{data.error} <button className="text-link" onClick={data.reload}>Reload request</button></Notice>}
      {data.data && identity.user && <RequestRecordView detail={data.data} user={identity.user} reload={data.reload}/>}
    </Access>
  </section>;
}

function RequestRecordView({ detail, user, reload }: { detail: Detail; user: Identity; reload: () => void }) {
  const { request, events, shareActive, possibleDuplicates, responses } = detail;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");
  const [edit, setEdit] = useState(false);
  const idempotency = useRef<{ data: string; key: string } | null>(null);
  const active = canTransition(request.status, "cancel");
  const staff = ["hospital", "blood_bank"].includes(user.role);
  const remaining = request.units - request.fulfilledUnits;
  const verification = request.verifiedAt ? dateLabel(request.verifiedAt) : active ? "Awaiting hospital confirmation" : "Verification was not completed";

  async function change(action: string, fields: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setNotice("");
    const payload = { action, version: request.version, ...fields };
    const data = JSON.stringify(payload);
    if (idempotency.current?.data !== data) idempotency.current = { data, key: crypto.randomUUID() };
    try {
      const result = await api<{ invited?: number }>("requests/" + request.id, payload, { key: idempotency.current.key });
      setNotice(action === "invite"
        ? result.invited ? result.invited + " sandbox invitations queued." : "No donor invitations were queued. Check outreach settings and donor availability."
        : "Request updated.");
      setEdit(false);
      reload();
    } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }

  async function share(revoke: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ token: string | null }>("requests/" + request.id + "/share", { revoke });
      setLink(result.token ? window.location.origin + "/share#" + result.token : "");
      setNotice(revoke ? "Share link revoked." : "Share link created. It expires in seven days.");
      reload();
    } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }

  async function invitation(id: string, state: string) {
    setBusy(true);
    setError("");
    try { await api("invitations/" + id, { state }); reload(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }

  const summary = request.hospital + " · " + statuses[request.status] + " · Updated " + dateLabel(request.updatedAt);

  return <div className="record-grid">
    <div className="stack">
      <section className="panel stack">
        <div className="toolbar"><span className="shortcut-icon"><Droplet size={22}/></span><StatusChip status={request.status}/></div>
        <h2>{request.bloodGroup} · {components[request.component]}</h2>
        <dl className="detail-grid"><div><dt>Hospital</dt><dd>{request.hospital} · {request.city}</dd></div><div><dt>Deadline</dt><dd>{dateLabel(request.deadline)}</dd></div><div><dt>Units requested</dt><dd>{request.units}</dd></div><div><dt>Institution-confirmed units</dt><dd>{request.fulfilledUnits} of {request.units}</dd></div><div><dt>Clinical verification</dt><dd>{verification}</dd></div><div><dt>Contact verification</dt><dd>{request.contactVerified ? "Verified" : "Unverified"}</dd></div></dl>
        <p className="muted">Updated {dateLabel(request.updatedAt)}</p>
        <button className="button outline fit" onClick={() => {
          if (!window.speechSynthesis) return setError("Spoken status is unavailable in this browser.");
          const utterance = new SpeechSynthesisUtterance(summary);
          utterance.lang = "en-IN";
          utterance.onerror = () => setError("Spoken status is unavailable in this browser.");
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        }}><Volume2 size={17}/> Read status aloud</button>
      </section>
      {possibleDuplicates > 0 && <Notice>Possible duplicate flagged. Check with the institution before continuing.</Notice>}
      {notice && <Notice>{notice}</Notice>}
      {error && <Notice bad>{error} <button className="text-link" onClick={reload}>Reload request</button></Notice>}
      {user.role === "attendant" && <section className="panel stack">
        <div className="panel-title"><Link2 size={20}/><h2>Share request status</h2></div>
        <p className="muted">Recipients can reopen the link to see the current status. Clinical details appear after hospital verification.</p>
        <div className="button-row"><button className="button outline" disabled={busy} onClick={() => void share(false)}>{shareActive ? "Replace share link" : "Create share link"}</button>{shareActive && <button className="text-link" disabled={busy} onClick={() => void share(true)}>Revoke link</button>}</div>
        {link && <><label>Share link<input readOnly value={link} onFocus={e => e.target.select()}/></label><div className="button-row"><Link className="text-link" href={link}>Open share page <ArrowRight size={16}/></Link><button className="button compact outline" onClick={async () => {
          try {
            if (isAndroidApp()) openAndroidAction("share", { text: summary, url: link });
            else if (navigator.share) await navigator.share({ title: "RaktSetu request status", text: summary, url: link });
            else {
              await navigator.clipboard.writeText(summary + "\n" + link);
              setNotice("Share text copied.");
            }
          } catch { setNotice("Select the link above to copy it."); }
        }}>Share or copy status</button></div></>}
      </section>}
      {user.role === "hospital" && canTransition(request.status, "verify") && <section className="panel stack">
        <div className="panel-title"><ShieldCheck size={20}/><h2>Verify requisition</h2></div>
        <form className="stack" onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); void change("verify", { reference: form.get("reference"), reviewed: form.get("reviewed") === "on" }); }}>
          <label>Requisition reference<input name="reference" required minLength={4} maxLength={64} placeholder="DEMO-REQ-001"/></label>
          <label className="checkbox"><input type="checkbox" name="reviewed" required/>I checked each critical field against the institutional requisition.</label>
          <button className="button primary fit" disabled={busy}>Confirm clinical verification</button>
        </form>
        <form className="button-row" onSubmit={e => { e.preventDefault(); const reason = new FormData(e.currentTarget).get("reason"); if (window.confirm("Reject this request and close verification?")) void change("reject", { reason }); }}>
          <label>Rejection reason<select name="reason" defaultValue="" required><option value="" disabled>Select a reason</option><option value="unable_to_verify">Unable to verify</option><option value="mismatch">Requisition mismatch</option><option value="duplicate">Duplicate request</option></select></label>
          <button className="button outline" disabled={busy}>Reject verification</button>
        </form>
      </section>}
      {staff && canTransition(request.status, "fulfill") && <section className="panel stack">
        <h2>Coordination and fulfillment</h2><div className="button-row">
          <Link className="button outline" href="/stock">View sandbox stock</Link>
          {request.status === "verified" && <button className="button outline" disabled={busy} onClick={() => void change("check")}>Mark availability check started</button>}
          {user.role === "blood_bank" && <button className="button outline" disabled={busy} onClick={() => void change("invite")}>Invite opted-in donors</button>}
        </div>
        <form className="stack" onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); void change("fulfill", { reference: form.get("reference"), units: Number(form.get("units")), confirmed: form.get("confirmed") === "on" }); }}>
          <div className="fields"><label>Outcome reference<input name="reference" required minLength={4} maxLength={64} placeholder={"DEMO-OUT-" + request.id.slice(0, 8).toUpperCase()}/></label><label>Units confirmed<input name="units" type="number" min="1" max={remaining} required/></label></div>
          <label className="checkbox"><input type="checkbox" name="confirmed" required/>I confirmed the fulfilled units in the authorized institutional record.</label>
          <button className="button primary fit" disabled={busy}>Record fulfilled units</button>
        </form>
      </section>}
      {staff && responses.length > 0 && <section className="panel stack"><h2>Donor responses</h2>{responses.map(response => {
        const next = ({ accepted: "scheduled", scheduled: "attended", attended: "donation_confirmed" } as Record<string, string>)[response.state];
        return <div className="toolbar" key={response.id}><strong>{response.name}</strong><span>{response.state.replaceAll("_", " ")}</span>{next && active && user.role === "blood_bank" && <button className="button outline compact" disabled={busy} onClick={() => void invitation(response.id, next)}>Mark {next.replaceAll("_", " ")}</button>}</div>;
      })}</section>}
      {user.role === "attendant" && canTransition(request.status, "edit") && <section className="panel stack">
        <button className="button outline fit" onClick={() => setEdit(!edit)}>{edit ? "Close edit form" : "Edit and reconfirm details"}</button>
        {edit && <form className="stack" onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          void change("edit", { request: { bloodGroup: values.get("group"), component: values.get("component"), units: Number(values.get("units")),
            deadline: deadlineFromIst(String(values.get("deadline"))), hospitalId: request.orgId, language: request.language, source: request.source,
            urgency: request.urgency, confirmed: true, forwardedAuthorized: values.get("forward") === "on", acknowledgeDuplicate: values.get("duplicate") === "on" } });
        }}>
          <div className="fields"><label>Blood group<select name="group" defaultValue={request.bloodGroup}>{groups.map(v => <option key={v}>{v}</option>)}</select></label><label>Component<select name="component" defaultValue={request.component}>{Object.entries(components).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label>Units<input type="number" name="units" min="1" max="20" required defaultValue={request.units}/></label><label>Deadline (IST)<input type="datetime-local" name="deadline" required defaultValue={istInput(request.deadline)}/></label></div>
          {["upload", "forwarded"].includes(request.source) && <label className="checkbox"><input type="checkbox" name="forward" required/>The forwarded appeal is current and authorized.</label>}
          <label className="checkbox"><input type="checkbox" name="duplicate"/>The hospital confirmed this is separate from any similar request.</label>
          <label className="checkbox"><input type="checkbox" required/>I checked the revised details against the requisition.</label><button className="button primary fit" disabled={busy}>Save confirmed changes</button>
        </form>}
      </section>}
      {active && (user.role === "attendant" || user.role === "hospital") && <button className="button danger fit" disabled={busy} onClick={() => { if (window.confirm("Cancel this request and close recruitment?")) void change("cancel"); }}>Cancel request</button>}
    </div>
    <section className="panel stack history"><div className="panel-title"><History size={20}/><h2>Request history</h2></div><ol>{events.map((event, index) => <li key={event.action + index}><strong>{eventLabels[event.action] ?? event.action.replaceAll("_", " ")}</strong><small>{dateLabel(event.createdAt)}</small></li>)}</ol></section>
  </div>;
}

export function SharedRequest() {
  const [view, setView] = useState<{ data?: PublicRequest; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const onHash = () => {
      setView(undefined);
      setAttempt(previous => previous + 1);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const token = window.location.hash.slice(1);
    api<PublicRequest>("public", { token }, { signal: timeoutSignal(18_000, controller.signal) }).then(data => {
      if (!controller.signal.aborted) setView({ data });
    }).catch(reason => {
      if (!controller.signal.aborted) setView({ error: message(reason) });
    });
    return () => controller.abort();
  }, [attempt]);
  const item = view?.data;
  function refresh() {
    setView(undefined);
    setAttempt(previous => previous + 1);
  }
  return <section className="container page">
    <PageHeading label="Live request link" title="Blood request status" description="Synthetic sandbox request"/>
    {!view && <p role="status" className="muted">Checking shared request…</p>}
    {view?.error && <Notice bad>{view.error} <button className="text-link" onClick={refresh}>Retry</button></Notice>}
    {item && <section className="panel stack narrow share-card"><StatusChip status={item.status}/><h2>{item.hospital}</h2><p>{item.city}</p>
      {item.verified && item.component ? <><p><ShieldCheck size={17}/> Clinically verified in sandbox</p><p><strong>{item.bloodGroup} · {components[item.component]}</strong></p><p>{item.remaining} of {item.units} units outstanding</p></> : <p>{item.status === "awaiting_clinical" ? "Clinical details will appear after hospital verification." : "This request is closed. Do not use this link to arrange a donation."}</p>}
      <p className="muted">Updated {dateLabel(item.updatedAt)}</p>
      {item.verified && canTransition(item.status, "invite") && <Link className="text-link" href="/notifications">Check donor invitations <ArrowRight size={16}/></Link>}
      <div className="button-row print-hide"><button className="button outline" onClick={refresh}>Refresh status</button><button className="button outline" onClick={() => window.print()}>Print status card</button></div>
    </section>}
    </section>;
}
