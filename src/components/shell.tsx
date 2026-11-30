
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useRef, useState, useSyncExternalStore } from "react";
import { Activity, ArrowUpRight, Droplet, Globe2, HeartHandshake, Menu, X } from "lucide-react";
import { locales, type Locale } from "@/lib/copy";
import { isAndroidDevelopmentApp, openAndroidAction } from "@/lib/android";

const LanguageContext = createContext<Locale>("en-IN");
export const useLocale = () => useContext(LanguageContext);
const ConnectedWorkspaceContext = createContext(false);
export const useConnectedWorkspace = () => useContext(ConnectedWorkspaceContext);
const observeApp = () => () => {};
const navigation = [
  { href: "/", label: "Request blood" },
  { href: "/requests", label: "Track request" },
  { href: "/donor", label: "Donate" },
  { href: "/help", label: "Help" },
];

export function Brand() {
  return <Link href="/" className="brand" aria-label="RaktSetu home"><span className="brand-mark"><Droplet size={24} fill="currentColor"/><Activity size={13}/></span><span>Rakt<span>Setu</span></span></Link>;
}

export function Shell({ children, publicWorkspace, connected }: { children: React.ReactNode; publicWorkspace: boolean; connected: boolean }) {
  const [locale, setLocale] = useState<Locale>("en-IN");
  const [mobile, setMobile] = useState(false);
  const main = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const welcome = connected && pathname === "/";
  const choosingRole = connected && pathname === "/roles";
  const focused = connected && ["/requester", "/request/new", "/donor", "/notifications"].includes(pathname);
  const androidDevelopment = useSyncExternalStore(observeApp, isAndroidDevelopmentApp, () => false);
  const openRoute = ["/", "/request/new", "/demo", "/help"].includes(pathname);
  const visibleNavigation = connected ? [...(choosingRole || focused ? [] : [{ href: "/workspace", label: "My workspace" }]), { href: "/help", label: "Help" }]
    : publicWorkspace ? navigation.filter(item => item.href !== "/requests") : navigation;
  const banner = pathname === "/demo" && (publicWorkspace || connected) ? (connected ? "Sample data" : "Demo mode · Synthetic data only")
    : connected || publicWorkspace ? null : "Sandbox workspace · Synthetic data only";
  const languageControl = <label className="locale"><Globe2 size={16} aria-hidden="true"/><select aria-label="Request language" value={locale} onChange={e => setLocale(e.target.value as Locale)}>{Object.entries(locales).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>;
  return <ConnectedWorkspaceContext.Provider value={connected}><LanguageContext.Provider value={locale}>
    <a className="skip" href="#main" onClick={event => {
      event.preventDefault();
      main.current?.focus();
    }}>Skip to content</a>
    {!welcome && banner && <div className="sandbox-bar"><span className="sandbox-dot"/>{banner}</div>}
    {!welcome && <header className="header" onKeyDown={event => {
      if (mobile && event.key === "Escape") {
        setMobile(false);
        menu.current?.focus();
      }
    }}>
      <div className="container header-inner">
        <Brand/>
        <nav id="main-navigation" className={mobile ? "nav open" : "nav"} aria-label="Main navigation">
          {visibleNavigation.map(({ href, label }) => <Link key={href} href={href} onClick={() => setMobile(false)} aria-current={(href === "/" ? pathname === href : pathname.startsWith(href)) ? "page" : undefined}>{label}</Link>)}
          {!publicWorkspace && !connected && mobile && <Link href="/institution" onClick={() => setMobile(false)}>Staff portal</Link>}
          {mobile && <div className="nav-language">{languageControl}</div>}
          {androidDevelopment && <button type="button" className="text-link" onClick={() => {
            setMobile(false);
            openAndroidAction("connection");
          }}>App connection</button>}
        </nav>
        <div className="header-tools">
          <div className="header-language">{languageControl}</div>
          {!connected && <Link className="button compact outline" href="/demo" onClick={() => setMobile(false)} aria-current={pathname === "/demo" ? "page" : undefined}>Demo</Link>}
          {!publicWorkspace && !connected && <Link className="button compact outline portal-link" href="/institution">Staff portal <ArrowUpRight size={15}/></Link>}
          <button ref={menu} aria-label={mobile ? "Close menu" : "Open menu"} aria-controls="main-navigation" aria-expanded={mobile} className="icon-button mobile-menu" onClick={() => setMobile(!mobile)}>{mobile ? <X size={23}/> : <Menu size={23}/>}</button>
        </div>
      </div>
    </header>}
    <main ref={main} id="main" tabIndex={-1}>{publicWorkspace && !openRoute ? <PublicRouteState path={pathname}/> : children}</main>
    {!welcome && !focused && <footer className="footer">
      <div className="container footer-inner"><Brand/><span><HeartHandshake size={17}/> One Voice. A Bridge to Life.</span><nav aria-label="Footer navigation">{publicWorkspace ? <Link href="/help">Emergency guidance</Link> : <>{!connected && <Link href="/demo">Demo roles</Link>}<Link href="/profile">Privacy &amp; account</Link>{!connected && <Link href="/institution">Staff portal</Link>}</>}</nav></div>
    </footer>}
  </LanguageContext.Provider></ConnectedWorkspaceContext.Provider>;
}

function PublicRouteState({ path }: { path: string }) {
  const donating = path === "/donor" || path === "/volunteer";
  return <section className="container page">
    <PageHeading label={donating ? "Blood donation" : "Coordination"} title={donating ? "Donate through a licensed blood centre" : "Live coordination is unavailable"} description={donating ? "Use e-RaktKosh to find a centre. Ask the centre about eligibility and current donation needs." : "RaktSetu needs verified institutions before requests can be submitted, tracked or fulfilled."}/>
    <div className="button-row">
      {donating ? <a className="button primary" href="https://www.eraktkosh.mohfw.gov.in/eraktkoshPortal/">Find a blood centre <ArrowUpRight size={16}/></a> : <Link className="button primary" href="/help">Get emergency guidance</Link>}
      <Link className="button outline" href="/demo">Explore the demo</Link>
    </div>
  </section>;
}

export function PageHeading({ label, title, description }: { label?: string; title: string; description?: string }) {
  return <header className="page-heading">{label && <span className="eyebrow"><span/>{label}</span>}<h1>{title}</h1>{description && <p>{description}</p>}</header>;
}
export function Notice({ children, bad = false }: { children: React.ReactNode; bad?: boolean }) {
  return <div role={bad ? "alert" : "status"} className={bad ? "notice bad" : "notice"}>{children}</div>;
}
