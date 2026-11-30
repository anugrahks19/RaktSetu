import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

function CellFlow() {
  return <div className="cell-flow" aria-hidden="true">
    <span className="flow-ring"/>
    <span className="flow-ring flow-ring-inner"/>
    <span className="flow-ring flow-ring-wide"/>
    <span className="flow-cell flow-cell-one"/>
    <span className="flow-cell flow-cell-two"/>
    <span className="flow-cell flow-cell-three"/>
    <span className="flow-cell flow-cell-four"/>
    <span className="flow-spark"/><span className="flow-spark flow-spark-end"/>
  </div>;
}

export function WelcomeSplash() {
  return <section className="welcome-splash">
    <div className="welcome-inner">
      <p className="welcome-brand"><span aria-hidden="true"/>Rakt<span>Setu</span></p>
      <CellFlow/>
      <div className="welcome-copy">
        <h1>Welcome</h1>
        <p>Request blood or respond to a donation invitation.</p>
        <Link className="welcome-sign-in" href="/roles" prefetch>Sign in <ArrowUpRight size={20} aria-hidden="true"/></Link>
      </div>
    </div>
  </section>;
}

export function LoadingSplash({ label = "Opening RaktSetu", overlay = false }: { label?: string; overlay?: boolean }) {
  return <div className={overlay ? "loading-splash loading-splash-overlay" : "loading-splash"} role="status" aria-label={label}>
    <CellFlow/>
    <p>{label}</p>
    <div className="loading-copy" aria-hidden="true">
      <span>Getting things ready</span>
      <span>Preparing your next screen</span>
      <span>Still working</span>
    </div>
  </div>;
}
