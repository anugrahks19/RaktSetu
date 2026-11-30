
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { ArrowRight, CircleUserRound, ClipboardList, Droplet, HeartHandshake, Hospital, ShieldCheck, Users } from "lucide-react";
import { api, message } from "@/lib/client";
import { roleLabels, uuid, type Role } from "@/lib/domain";
import { Notice, PageHeading, useConnectedWorkspace } from "./shell";
import { LoadingSplash } from "./splash";

const nextPaths: Record<string, string> = {
  review: "/request/new#resume", upload: "/request/new?mode=upload", requests: "/requests", donor: "/donor", volunteer: "/volunteer",
  institution: "/institution", profile: "/profile", organization: "/organization", platform: "/platform", notifications: "/notifications", stock: "/stock",
  voice: "/request/new?mode=voice", typed: "/request/new", workspace: "/workspace",
};
const rolePaths: Record<Role, string> = { attendant: "/requests", donor: "/donor", hospital: "/institution", blood_bank: "/stock", volunteer: "/institution", org_admin: "/organization", platform_admin: "/platform" };
const demo = [
  { role: "attendant", icon: ClipboardList, action: "Create and track a request" },
  { role: "hospital", icon: Hospital, action: "Review and verify a requisition" },
  { role: "blood_bank", icon: Droplet, action: "Check stock and coordinate donors" },
  { role: "donor", icon: HeartHandshake, action: "Respond to an invitation" },
  { role: "volunteer", icon: Users, action: "View the coordination queue" },
  { role: "org_admin", icon: CircleUserRound, action: "Manage staff and plans" },
  { role: "platform_admin", icon: ShieldCheck, action: "Manage institution access" },
] as const;

type AccountMode = "login" | "requester" | "donor" | "invite";

function acceptsDestination(role: Role, next: string, requestId?: string) {
  if (requestId) return ["attendant", "hospital", "blood_bank", "org_admin"].includes(role);
  if (["review", "upload", "voice", "typed", "requests"].includes(next)) return role === "attendant";
  if (next === "volunteer") return role === "attendant" || role === "donor";
  if (next === "donor" || next === "notifications") return role === "donor";
  if (next === "institution") return ["hospital", "blood_bank", "volunteer", "org_admin"].includes(role);
  if (next === "stock") return ["hospital", "blood_bank", "org_admin"].includes(role);
  if (next === "organization") return role === "org_admin";
  if (next === "platform") return role === "platform_admin";
  return true;
}

export function SignIn({ next, demoOnly = false, initialMode, audience }: {
  next: string; demoOnly?: boolean; initialMode?: AccountMode; audience?: "donor" | "staff" | "admin";
}) {
  const router = useRouter();
  const connected = useConnectedWorkspace();
  const [mode, setMode] = useState<AccountMode>(connected ? initialMode ?? "login" : "login");
  const create = mode !== "login";
  const [busy, setBusy] = useState("");
  const [navigating, startNavigation] = useTransition();
  const pending = Boolean(busy) || navigating;
  const [error, setError] = useState("");
  const requestId = next.startsWith("request:") ? uuid.safeParse(next.slice(8)).data : undefined;
  const destination = requestId ? "/requests/" + requestId : Object.hasOwn(nextPaths, next) ? nextPaths[next] : undefined;

  async function authenticate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = data.get("email");
    const password = data.get("password");
    setBusy("auth");
    setError("");
    try {
      const details = { email, password };
      const profile = { ...details, name: data.get("name") };
      const response = mode === "invite"
        ? await api<{ role: Role }>("auth/claim", { ...profile, code: String(data.get("code")).trim() })
        : create
          ? await api<{ role: Role }>("auth/register", { ...profile, role: connected ? mode === "donor" ? "donor" : "attendant" : data.get("role") })
          : await api<{ role: Role }>("auth/login", details);
      startNavigation(() => {
        router.replace(connected ? (destination && acceptsDestination(response.role, next, requestId) ? destination : "/workspace") : destination ?? "/profile");
      });
    } catch (reason) {
      setError(message(reason));
    } finally { setBusy(""); }
  }

  async function choose(role: Role) {
    setBusy(role);
    setError("");
    try {
      await api("auth/demo", { role });
      router.push(acceptsDestination(role, next, requestId) && destination ? destination : rolePaths[role]);
    } catch (reason) {
      setError(message(reason));
    } finally { setBusy(""); }
  }

  const audienceTitle = audience === "donor" ? "Donor sign-in" : audience === "staff" ? "Institution sign-in" : audience === "admin" ? "Administrator sign-in" : "Sign in to RaktSetu";
  const title = demoOnly ? "Choose a demo role" : mode === "invite" ? "Accept a staff invitation"
    : create ? connected ? "Create a donor account" : "Create a sandbox account" : audienceTitle;
  function selectMode(value: AccountMode) { setMode(value); setError(""); }
  return <section className="container page">
    <PageHeading label={demoOnly ? "Sandbox access" : "Account access"} title={title}
      description={demoOnly ? "Switch roles while following a synthetic request through coordination." : connected ? undefined : "Use a synthetic email address for a sandbox account."}/>
    {error && <Notice bad>{error}</Notice>}
    {connected && pending && <LoadingSplash label={busy ? "Checking your account" : "Opening your workspace"} overlay/>}
    {!demoOnly && <form className="panel stack narrow" onSubmit={authenticate} aria-busy={pending}>
      <fieldset className="stack" disabled={pending}>
      {create && <label>Display name<input name="name" required minLength={2} maxLength={70} autoComplete="name"/></label>}
      <label>Email<input name="email" type="email" required maxLength={150} autoComplete="email"/></label>
      {mode === "invite" && <label>Invitation code<input name="code" required minLength={43} maxLength={43} autoComplete="off" spellCheck={false}/></label>}
      <label>Password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={create ? "new-password" : "current-password"}/></label>
      {create && !connected && <label>Account type<select name="role"><option value="attendant">Patient attendant</option><option value="donor">Blood donor</option></select></label>}
      <div className="button-row"><button className="button primary" disabled={pending}>{mode === "invite" ? "Activate account" : create ? "Create account" : "Sign in"}<ArrowRight size={17}/></button>
        {create && <button type="button" className="text-link" disabled={Boolean(busy)} onClick={() => selectMode("login")}>Use an existing account</button>}
      </div>
      {!create && (connected ? <div className="account-options">
        {!audience && <Link className="text-link fit" href="/demo?mode=accounts">Use demo accounts</Link>}
        {!audience && <Link className="text-link fit" href={"/signin?mode=requester&next=" + encodeURIComponent(next)}>Requester sign in with OTP</Link>}
        {(!audience || audience === "donor") && <button type="button" className="text-link" disabled={Boolean(busy)} onClick={() => selectMode("donor")}>Create donor account</button>}
        {audience !== "donor" && <button type="button" className="text-link" disabled={Boolean(busy)} onClick={() => selectMode("invite")}>Accept staff invitation</button>}
      </div> : <button type="button" className="text-link fit" disabled={Boolean(busy)} onClick={() => selectMode("requester")}>Create an account</button>)}
      {!connected && <Link className="text-link fit" href={"/demo?next=" + encodeURIComponent(next)}>Use a sandbox account</Link>}
      {audience && <Link className="text-link fit" href="/roles">Change role</Link>}
      </fieldset>
    </form>}
    {demoOnly && <div className="shortcuts demo-grid">{demo.map(({ role, icon: Icon, action }) => <button key={role} type="button" className="shortcut" disabled={Boolean(busy)} onClick={() => choose(role)}><span className="shortcut-icon"><Icon size={21}/></span><span><strong>{roleLabels[role]}</strong><small>{busy === role ? "Opening workspace…" : action}</small></span><ArrowRight size={17}/></button>)}</div>}
  </section>;
}
