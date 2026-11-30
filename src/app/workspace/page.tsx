import { redirect } from "next/navigation";
import { RoleDashboard } from "@/components/role-portal";
import { connectedWorkspaceEnabled } from "@/server/access";

export default function WorkspacePage() {
  if (!connectedWorkspaceEnabled()) redirect("/");
  return <RoleDashboard/>;
}
