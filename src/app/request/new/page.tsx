
import { Intake } from "@/components/intake";
import { RequestWorkspace } from "@/components/role-portal";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";
export default async function NewRequest({ searchParams }: { searchParams: Promise<{ mode?: string; text?: string }> }) {
  const { mode, text } = await searchParams;
  const initialText = typeof text === "string" ? text.slice(0, 3000) : "";
  if (publicWorkspaceEnabled()) return <Intake mode="typed" initialText={initialText} publicWorkspace/>;
  if (connectedWorkspaceEnabled()) return <RequestWorkspace mode={mode === "voice" ? "home" : mode === "upload" ? "upload" : "typed"} initialText={initialText}/>;
  const intakeMode = mode === "upload" ? "upload" : "typed";
  return <Intake key={intakeMode} mode={intakeMode} initialText={initialText}/>;
}
