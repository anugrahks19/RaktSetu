"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Building2, ClipboardList, HeartHandshake, RotateCcw } from "lucide-react";
import { type Draft, type HospitalAliases, type Status, statuses } from "@/lib/domain";
import { raktGuard } from "@/lib/raktguard";
import { Notice, PageHeading } from "./shell";
import { DraftDetails, WisprInput } from "./wispr-input";
import { DemoSignIn } from "./demo-signin";
import type { DemoRole } from "@/lib/demo-roles";
import { Intake } from "./intake";
import { RequesterSignIn } from "./requester-signin";
import { createTrainingInvitations, linkedInvitation, trainingSites, TrainingDonorDashboard, TrainingPlatformDashboard, TrainingStaffDashboard, type TrainingSite } from "./training-dashboards";
import type { DonationResponse } from "./donation-invitations";

const hospital: HospitalAliases = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Anvaya Demo Hospital",
  city: "Kochi",
  contact: null,
  aliases: ["anvaya", "अन्वया", "അൻവയ"],
};

const example = "We need two units of B positive packed red cells at Anvaya Demo Hospital for surgery tomorrow morning.";
const sampleDeadline = "2026-12-13T05:00:00.000Z";
const seededDraft: Draft = {
  bloodGroup: "B+", component: "red_cells", units: 2, hospitalId: hospital.id,
  deadline: sampleDeadline,
};
const stages = [
  { actor: "staff", role: "Hospital coordinator", action: "Confirm clinical verification", detail: "Compare the sample request with requisition DEMO-4107.", status: "awaiting_clinical" },
  { actor: "staff", role: "Blood bank coordinator", action: "Check sample availability", detail: "Review the training blood bank's latest stock observation.", status: "verified" },
  { actor: "staff", role: "Blood bank coordinator", action: "Invite demo donors", detail: "Send simulated invitations to two opted-in demo donors.", status: "checking_availability" },
  { actor: "donor", role: "Aarav Menon", action: "Accept demo invitation", detail: "The donor can review the location and accept or decline.", status: "coordinating" },
  { actor: "staff", role: "Blood bank coordinator", action: "Record 1 confirmed unit", detail: "Record the first unit from the sample institutional receipt.", status: "coordinating" },
  { actor: "staff", role: "Blood bank coordinator", action: "Record final confirmed unit", detail: "Record the remaining unit using a second sample receipt.", status: "partial" },
] satisfies { actor: DemoRole; role: string; action: string; detail: string; status: Status }[];
const demoTitles: Record<DemoRole, string> = {
  requester: "Requests", staff: "Institution dashboard", donor: "Donations", admin: "Admin dashboard",
};

export function PublicDemo({ startWithAccounts = false, selectedRole }: {
  startWithAccounts?: boolean; selectedRole?: DemoRole;
}) {
  const [usingAccounts, setUsingAccounts] = useState(startWithAccounts);
  const [role, setRole] = useState<DemoRole | null>(null);
  const [signInRole, setSignInRole] = useState(selectedRole);
  const [step, setStep] = useState(0);
  const [sites, setSites] = useState(trainingSites);
  const [activity, setActivity] = useState<string[]>([]);
  const [invitations] = useState(() => createTrainingInvitations(sampleDeadline));
  const [responses, setResponses] = useState<Record<string, DonationResponse>>({});
  const [preview, setPreview] = useState<ReturnType<typeof raktGuard> | null>(null);
  const [dictationVersion, setDictationVersion] = useState(0);
  const current = stages[step];
  const status = current?.status ?? "fulfilled";
  const fulfilled = step >= stages.length ? 2 : step === stages.length - 1 ? 1 : 0;
  const institutionActive = sites.find(site => site.id === "anvaya")?.active ?? false;
  const canAct = institutionActive && current && (!usingAccounts || (current.actor === "staff" && role === "staff"));
  const showSignIn = usingAccounts && !role;
  const availableInvitations = invitations.filter(row => row.id !== linkedInvitation || step >= 3).map(row => ({
    ...row, state: responses[row.id] === "declined" || responses[row.id] === "withdrawn" ? responses[row.id]
      : row.id === linkedInvitation && (!institutionActive || step >= stages.length) ? "closed" : responses[row.id] ?? row.state,
  }));

  function respondToInvitation(id: string, reply: DonationResponse) {
    const invitation = availableInvitations.find(row => row.id === id);
    const allowed = reply === "withdrawn" ? ["accepted", "scheduled"] : ["invited"];
    if (!invitation || !allowed.includes(invitation.state)) return;
    setResponses(old => ({ ...old, [id]: reply }));
    if (id === linkedInvitation && reply !== "withdrawn") setStep(value => value === 3 ? 4 : value);
  }

  function advanceScenario() {
    if (!canAct) return;
    if (step === 3) respondToInvitation(linkedInvitation, "accepted");
    else setStep(value => value === step ? value + 1 : value);
  }

  function toggleInstitution(site: TrainingSite) {
    setSites(previous => previous.map(item => item.id === site.id ? { ...item, active: !site.active } : item));
    setActivity(previous => [(site.active ? "Suspended " : "Enabled ") + site.name, ...previous]);
  }

  function addInstitution(name: string, city: string) {
    setSites(previous => [...previous, { id: crypto.randomUUID(), name, city, active: true, outreach: false }]);
    setActivity(previous => ["Added " + name + " in " + city, ...previous]);
  }

  function resetScenario() {
    setStep(0);
    setSites(trainingSites);
    setResponses({});
    setActivity([]);
    setPreview(null);
    setDictationVersion(version => version + 1);
  }
  function signInAs(account: DemoRole) {
    setRole(account);
    setSignInRole(undefined);
  }
  if (showSignIn && signInRole === "requester") {
    return <RequesterSignIn onTrainingSignIn={() => signInAs("requester")} onBack={selectedRole ? undefined : () => setSignInRole(undefined)}/>;
  }
  const currentRequest = <section className="panel stack" aria-labelledby="sample-request">
    <div className="panel-title"><ClipboardList size={21}/><h2 id="sample-request">Family request DEMO-4107</h2></div>
    <Notice><strong>{statuses[status]}</strong><span> · {fulfilled} of 2 units confirmed</span></Notice>
    <DraftDetails draft={seededDraft} hospital={hospital.name}/>
    {current && <p><strong>{current.role}</strong> · {current.detail}</p>}
    {canAct && <button type="button" className="button primary fit" onClick={advanceScenario}>{current.action}<ArrowRight size={16}/></button>}
    {role === "staff" && step === 3 && <p className="muted">Waiting for the donor’s reply.</p>}
    {!institutionActive && <Notice>The demo institution is suspended.</Notice>}
    {!current && <Notice>Sample fulfillment complete. The demo donor invitations are closed.</Notice>}
  </section>;
  const history = <section className="panel stack" aria-labelledby="demo-history">
    <div className="panel-title"><ClipboardList size={21}/><h2 id="demo-history">Request history</h2></div>
    <ul className="demo-history">
      {stages.slice(0, step).map((item, index) => <li key={item.action}>{item.role} · {index === 3
        ? ({ accepted: "Accepted the invitation", declined: "Declined the invitation", withdrawn: "Withdrew from the invitation" }[responses[linkedInvitation]] ?? item.action)
        : item.action}</li>)}
      <li>DEMO-4107 · Family checked the requisition and submitted 2 units</li>
      <li>DEMO-4093 · O− red cells · 1 of 1 units confirmed</li>
      <li>DEMO-4089 · A+ platelets · Cancelled by the family</li>
    </ul>
  </section>;

  return <section className="container page demo-workspace">
    <PageHeading label={usingAccounts ? undefined : "Interactive demo"} title={role ? demoTitles[role] : showSignIn ? "Sign in" : "Follow a sample request"}
      description={!usingAccounts ? "Try the family, hospital, blood bank and donor steps with a preloaded case." : undefined}/>
    <div className="button-row print-hide">
      {signInRole ? <Link className="text-link" href="/roles">Choose another role</Link> : !role && <Link className="text-link" href="/">Exit demo</Link>}
      {!usingAccounts && <button className="button outline" type="button" onClick={() => setUsingAccounts(true)}>Use demo accounts</button>}
      {role && <button className="text-link" type="button" onClick={() => { setRole(null); setPreview(null); setDictationVersion(version => version + 1); }}>Switch demo account</button>}
      {showSignIn && !signInRole && <button className="button outline" type="button" onClick={() => setUsingAccounts(false)}>Back to walkthrough</button>}
      {(!usingAccounts || role === "admin") && <button className="button outline" type="button" onClick={resetScenario}><RotateCcw size={16}/> Reset demo</button>}
    </div>
    {showSignIn ? <DemoSignIn selectedRole={signInRole} onSignIn={signInAs} onSelectRequester={() => setSignInRole("requester")}/>
      : role === "donor" ? <TrainingDonorDashboard invitations={availableInvitations} respond={respondToInvitation}/>
      : role === "staff" ? <TrainingStaffDashboard status={status} fulfilled={fulfilled} invitations={availableInvitations} history={history}>{currentRequest}</TrainingStaffDashboard>
      : role === "admin" ? <TrainingPlatformDashboard sites={sites} toggle={toggleInstitution} add={addInstitution} activity={activity}/>
      : role === "requester" ? <>
        <Notice>{hospital.name} · <strong>{statuses[status]}</strong> · {fulfilled} of 2 units confirmed</Notice>
        <Intake mode="home" publicWorkspace demoHospital={hospital}/>
      </>
      : <>
    <div className="demo-grid">
      {currentRequest}
      <section className="panel stack" aria-labelledby="sample-network">
        <div className="panel-title"><Building2 size={21}/><h2 id="sample-network">Hospital and blood bank</h2></div>
        <p><strong>{hospital.name}</strong> · {hospital.city}</p>
        <p><strong>Kochi Training Blood Centre</strong> · Last sample observation shows 3 units of B+ red cells. Staff confirm inventory separately.</p>
        <div className="panel-title"><HeartHandshake size={21}/><h2>Donor coordination</h2></div>
        <p><strong>Aarav Menon</strong> · {step >= 6 ? "Closed" : step >= 4 ? ({ accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn" }[responses[linkedInvitation]] ?? "Responded") : step >= 3 ? "Invitation sent" : "Opted in"}</p>
        <p><strong>Meera Nair</strong> · {step >= 6 ? "Closed" : step >= 3 ? "Awaiting response" : "Opted in"}</p>
      </section>
    </div>
    {history}
    {!usingAccounts && <WisprInput key={dictationVersion} initialText={example} onCheck={text => setPreview(raktGuard(text, [hospital]))}/>}
    {preview && <section className="panel stack" aria-labelledby="demo-preview">
      <h2 id="demo-preview">Demo dictation review</h2>
      <DraftDetails draft={preview.draft} hospital={preview.draft.hospitalId === hospital.id ? hospital.name : undefined}/>
      <p>This review is separate from the preloaded request. Compare any extracted fields with the sample requisition.</p>
    </section>}
    </>}
  </section>;
}
