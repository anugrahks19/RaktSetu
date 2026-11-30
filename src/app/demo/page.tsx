
import { SignIn } from "@/components/signin";
import { PublicDemo } from "@/components/public-demo";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";
import { getDemoRole } from "@/lib/demo-roles";

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string; role?: string }> }) {
  const { next, mode, role } = await searchParams;
  const connected = connectedWorkspaceEnabled();
  if (publicWorkspaceEnabled() || connected) {
    const selectedRole = connected && mode === "accounts" ? getDemoRole(role) : undefined;
    return <PublicDemo key={mode === "accounts" ? selectedRole ?? "accounts" : "walkthrough"} startWithAccounts={mode === "accounts"} selectedRole={selectedRole}/>;
  }
  return <SignIn next={typeof next === "string" ? next : ""} demoOnly/>;
}
