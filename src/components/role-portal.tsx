"use client";

import Link from "next/link";
import { ClipboardList, HeartHandshake, Hospital, Mic, Settings, ShieldCheck } from "lucide-react";
import { roleLabels, type Role } from "@/lib/domain";
import { Access, useIdentity, useRemote } from "./session";
import { Notice, PageHeading } from "./shell";
import { Intake } from "./intake";
import { ActionCards, type Action } from "./action-cards";
import { CoordinationCharts, DashboardMetrics, InstitutionCharts } from "./dashboard-charts";
import type { Metrics, Org } from "@/server/operations";

const request: Action = { title: "Start a blood request", description: "Speak, type or paste the details for review.", href: "/request/new?mode=voice", icon: Mic };
const tracking: Action = { title: "Track requests", description: "Follow verification, coordination and confirmed fulfillment.", href: "/requests", icon: ClipboardList };
const donations: Action = { title: "Donations", description: "Respond to invitations and manage availability.", href: "/donor", icon: HeartHandshake };
const queue: Action = { title: "Institution desk", description: "Manage requests and view stock for your institution.", href: "/institution", icon: Hospital };
const organization: Action = { title: "Organization settings", description: "Manage your institution’s staff and outreach settings.", href: "/organization", icon: Settings };
const platform: Action = { title: "Institution administration", description: "Onboard institutions, issue staff invitations and manage access.", href: "/platform", icon: ShieldCheck };
const actions: Record<Role, Action[]> = {
  attendant: [request, tracking], donor: [donations], hospital: [queue],
  blood_bank: [queue], volunteer: [queue], org_admin: [queue, organization], platform_admin: [platform],
};
const titles: Record<Role, string> = {
  attendant: "Requests", donor: "Donations", hospital: "Institution dashboard",
  blood_bank: "Institution dashboard", org_admin: "Institution dashboard", platform_admin: "Admin dashboard", volunteer: "Volunteer workspace",
};

function AccountOverview({ role }: { role: Role }) {
  const institutions = useRemote<Org[]>(role === "platform_admin" ? "platform" : null);
  const coordination = useRemote<Metrics>(["hospital", "blood_bank", "org_admin"].includes(role) ? "institution/metrics" : null);
  const problem = institutions.error || coordination.error;
  if (problem) return <Notice bad>{problem}</Notice>;
  if (institutions.loading || coordination.loading) return <p role="status" className="muted">Loading dashboard metrics…</p>;
  if (institutions.data) return <InstitutionCharts institutions={institutions.data}/>;
  if (!coordination.data) return null;
  const { active, awaiting, fulfilled, donorResponses } = coordination.data;
  return <div className="stack">
    <DashboardMetrics items={[
      { label: "Active requests", value: active }, { label: "Awaiting verification", value: awaiting },
      { label: "Fulfilled requests", value: fulfilled }, { label: "Donor responses", value: donorResponses },
    ]}/>
    <CoordinationCharts data={coordination.data} bloodCentre={role === "blood_bank"}/>
  </div>;
}

export function RoleDashboard() {
  const identity = useIdentity();
  const user = identity.user;
  return <section className="container page">
    <PageHeading label={user ? roleLabels[user.role] : "Account access"} title={user ? titles[user.role] : "Your RaktSetu workspace"}/>
    <Access identity={identity} next="workspace">
      {user && <div className="stack">
        <div className="toolbar"><p className="muted">{user.name}</p><Link className="text-link" href="/profile">Account settings</Link></div>
        <ActionCards cards={actions[user.role]}/>
        <AccountOverview role={user.role}/>
      </div>}
    </Access>
  </section>;
}

export function RequestWorkspace({ mode, initialText = "" }: { mode: "home" | "typed" | "upload"; initialText?: string }) {
  const identity = useIdentity();
  if (identity.user?.role === "attendant" && !identity.error) return <Intake key={identity.user.id + mode} mode={mode} initialText={initialText}/>;
  return <section className="container page">
    <PageHeading label="Requester workspace" title="Start a blood request"/>
    <Access identity={identity} roles={["attendant"]} next={mode === "home" ? "voice" : mode}>{null}</Access>
  </section>;
}
