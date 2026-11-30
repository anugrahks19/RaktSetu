import { redirect } from "next/navigation";
import { RequesterSignIn } from "@/components/requester-signin";
import { connectedWorkspaceEnabled } from "@/server/access";

export default function RequesterPage() {
  if (!connectedWorkspaceEnabled()) redirect("/");
  return <RequesterSignIn destination="/request/new?mode=voice"/>;
}
