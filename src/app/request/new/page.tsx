
import { Intake } from "@/components/intake";
import { RequestWorkspace } from "@/components/role-portal";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";
export default async function NewRequest({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  if (publicWorkspaceEnabled()) return <Intake mode="typed" publicWorkspace/>;
  const { mode } = await searchParams;
  if (connectedWorkspaceEnabled()) return <RequestWorkspace mode={mode === "voice" ? "home" : mode === "upload" ? "upload" : "typed"}/>;
  const intakeMode = mode === "upload" ? "upload" : "typed";
  return <Intake key={intakeMode} mode={intakeMode}/>;
}
