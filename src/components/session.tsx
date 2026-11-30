
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { api, message, timeoutSignal } from "@/lib/client";
import type { Identity, Role } from "@/lib/domain";
import { Notice, useConnectedWorkspace } from "./shell";
import { LoadingSplash } from "./splash";

export function useRemote<T>(path: string | null) {
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt(old => old + 1), []);
  const [settled, setSettled] = useState<{ path: string; attempt: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const signal = timeoutSignal(18_000, controller.signal);
    api<T>(path, undefined, { signal }).then(data => {
      if (!controller.signal.aborted) setSettled({ path, attempt, data });
    }).catch(error => {
      if (!controller.signal.aborted) setSettled({ path, attempt, error: message(error) });
    });
    return () => controller.abort();
  }, [path, attempt]);
  const current = settled?.path === path ? settled : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && current?.attempt !== attempt), reload };
}
export function useIdentity() {
  const state = useRemote<{ user: Identity | null }>("me");
  const { reload } = state;
  useEffect(() => {
    function resume(event: PageTransitionEvent) { if (event.persisted) reload(); }
    window.addEventListener("focus", reload);
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener("pageshow", resume);
    };
  }, [reload]);
  return { ...state, user: state.data?.user };
}

export function Access({ identity, roles, next, children }: { identity: ReturnType<typeof useIdentity>; roles?: Role[]; next: string; children: React.ReactNode }) {
  const connected = useConnectedWorkspace();
  if (identity.error) return <Notice bad>{identity.error} <button className="text-link" onClick={identity.reload}>Retry</button></Notice>;
  if (identity.loading && !identity.user) return connected ? <LoadingSplash label="Checking your session"/> : <p role="status" className="muted">Checking your session…</p>;
  const returnTo = encodeURIComponent(next);
  if (!identity.user) return <div className="panel stack"><p>Sign in to open this workspace.</p><Link className="button primary fit" href={"/signin?next=" + returnTo}><LogIn size={17}/> Sign in</Link>{!connected && <Link className="text-link fit" href={"/demo?next=" + returnTo}>Use a sandbox account</Link>}</div>;
  if (roles && !roles.includes(identity.user.role)) return <Notice bad>This workspace requires a different role. {connected ? <Link href="/workspace">Go to your workspace</Link> : <Link href={"/demo?next=" + returnTo}>Switch demo account</Link>}</Notice>;
  return <>{identity.loading && <p role="status" className="muted">Checking your session…</p>}<div key={identity.user.id} hidden={identity.loading}>{children}</div></>;
}
