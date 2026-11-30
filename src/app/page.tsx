
import { Intake } from "@/components/intake";
import { WelcomeSplash } from "@/components/splash";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";

export default function Home() {
  if (connectedWorkspaceEnabled()) return <WelcomeSplash/>;
  return <Intake mode="home" publicWorkspace={publicWorkspaceEnabled()}/>;
}
