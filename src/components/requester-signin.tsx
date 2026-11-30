"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, message } from "@/lib/client";
import { Notice, PageHeading } from "./shell";
import { LoadingSplash } from "./splash";

type RequesterSignInProps = { destination: string; onTrainingSignIn?: never; onBack?: never }
  | { destination?: never; onTrainingSignIn: () => void; onBack?: () => void };

function indianMobile(value: string) {
  return value.replace(/[\s()-]/g, "").replace(/^\+91/, "");
}

export function RequesterSignIn({ destination, onTrainingSignIn, onBack }: RequesterSignInProps) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const codeInput = useRef<HTMLInputElement>(null);
  const pending = busy || navigating;
  useEffect(() => { if (code) codeInput.current?.focus(); }, [code]);

  async function issue() {
    setError("");
    if (!/^[6-9]\d{9}$/.test(indianMobile(phone))) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    setBusy(true);
    try {
      const nextCode = onTrainingSignIn
        ? String(Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 1_000_000)).padStart(6, "0")
        : (await api<{ code: string }>("auth/requester-code", {})).code;
      setCode(nextCode);
      if (codeInput.current) codeInput.current.value = "";
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const answer = new FormData(event.currentTarget).get("code");
    if (onTrainingSignIn) {
      if (answer === code) onTrainingSignIn();
      else setError("That code does not match. Enter the training OTP shown above.");
      return;
    }
    setBusy(true);
    try {
      await api("auth/requester-verify", { code: answer });
      startNavigation(() => router.replace(destination));
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }

  return <section className="container page">
    <PageHeading label="Requester sign-in" title={code ? "Enter OTP" : "Enter your phone number"}/>
    {pending && <LoadingSplash label="Checking requester access" overlay/>}
    <div className="panel stack narrow">
      {code ? <form className="stack" onSubmit={verify}>
        <p className="muted">+91 •••••• {indianMobile(phone).slice(-4)} · Code shown on this screen for training.</p>
        <Notice>Training OTP <strong>{code}</strong>{!onTrainingSignIn && " · Expires in 5 minutes"}</Notice>
        <label>One-time code<input ref={codeInput} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
        <div className="button-row"><button className="button primary" disabled={pending}>Verify OTP</button>
          <button type="button" className="text-link" disabled={pending} onClick={() => { setCode(""); setError(""); }}>Change number</button>
          <button type="button" className="text-link" disabled={pending} onClick={() => void issue()}>Get a new code</button></div>
      </form> : <form className="stack" onSubmit={event => { event.preventDefault(); void issue(); }}>
        <label>Phone number<input name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} maxLength={18}
          required disabled={pending} onChange={event => setPhone(event.target.value)}/></label>
        <button className="button primary fit" disabled={pending}>Get OTP</button>
      </form>}
      {error && <Notice bad>{error}</Notice>}
      {onBack ? <button className="text-link fit" type="button" onClick={onBack}>Choose another role</button>
        : <Link className="text-link fit" href="/roles">Choose another role</Link>}
    </div>
  </section>;
}
