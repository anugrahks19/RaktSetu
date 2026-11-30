
import Link from "next/link";
import { ArrowUpRight, Building2, Phone, ShieldCheck } from "lucide-react";
import { PageHeading } from "@/components/shell";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";

export default function Help() {
  return <section className="container page"><PageHeading label="Emergency guidance" title="Contact your treating hospital" description="Ask the treating team or its licensed blood centre about the requisition and current sourcing options."/>
    <div className="shortcuts">
      <a href="tel:112" className="shortcut"><span className="shortcut-icon"><Phone size={21}/></span><span><strong>Call 112</strong><small>India’s emergency assistance number</small></span><ArrowUpRight size={17}/></a>
      <a href="https://www.eraktkosh.mohfw.gov.in/eraktkoshPortal/" className="shortcut"><span className="shortcut-icon"><Building2 size={21}/></span><span><strong>Find a blood centre</strong><small>Open the official e-RaktKosh portal</small></span><ArrowUpRight size={17}/></a>
      {!publicWorkspaceEnabled() && <Link href="/requests" className="shortcut"><span className="shortcut-icon"><ShieldCheck size={21}/></span><span><strong>Check a request</strong><small>See its latest coordination status</small></span><ArrowUpRight size={17}/></Link>}
    </div>
    <div className="panel stack guidance"><h2>Have the requisition ready</h2><p>Check the requested blood group, component, units, hospital and deadline with the treating team. Ask the blood centre to confirm inventory directly.</p></div>
    {connectedWorkspaceEnabled() && <Link className="text-link fit" href="/demo?mode=accounts">Explore sample data <ArrowUpRight size={15}/></Link>}
  </section>;
}
