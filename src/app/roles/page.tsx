import { redirect } from "next/navigation";
import { HeartHandshake, Hospital, Mic, ShieldCheck } from "lucide-react";
import { ActionCards, type Action } from "@/components/action-cards";
import { connectedWorkspaceEnabled } from "@/server/access";

const roles: Action[] = [
  { title: "Requester", description: "Make a blood request and follow its status.", href: "/requester", icon: Mic },
  { title: "Donor", description: "Choose where you can donate and respond to invitations.", href: "/signin?as=donor&next=donor", icon: HeartHandshake },
  { title: "Hospital or blood centre", description: "Manage requests, stock and donor coordination.", href: "/signin?as=staff&next=institution", icon: Hospital },
  { title: "Administrator", description: "Manage institutions and staff access.", href: "/signin?as=admin&next=platform", icon: ShieldCheck },
];

export default function RolesPage() {
  if (!connectedWorkspaceEnabled()) redirect("/signin");
  return <section className="container page role-picker">
    <header className="page-heading"><h1>Sign in</h1><p>Choose the role you want to continue with.</p></header>
    <ActionCards cards={roles}/>
  </section>;
}
