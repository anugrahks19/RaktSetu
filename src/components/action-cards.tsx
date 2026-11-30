import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";

export type Action = { title: string; description: string; href: string; icon: LucideIcon };

export function ActionCards({ cards }: { cards: Action[] }) {
  return <div className="role-grid">{cards.map(({ title, description, href, icon: Icon }) =>
    <Link key={href} className="panel role-card" href={href}>
      <span className="shortcut-icon"><Icon size={22} aria-hidden="true"/></span>
      <span><strong>{title}</strong><small>{description}</small></span>
      <ArrowRight className="role-arrow" size={18} aria-hidden="true"/>
    </Link>,
  )}</div>;
}
