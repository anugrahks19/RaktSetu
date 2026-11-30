"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Notice } from "./shell";
import { demoRoles, type DemoRole } from "@/lib/demo-roles";

const demoAccounts = [
  { label: "Admin", role: "admin", email: "admin.raktsetu@gmail.com", password: "RaktSetu#Adm94!" },
  { label: "Institution staff", role: "staff", email: "hosndbc.raktsetu@gmail.com", password: "RaktSetu#Hsp72!" },
  { label: "Donor", role: "donor", email: "donor.raktsetu@gmail.com", password: "RaktSetu#Dnr58!" },
] as const;
export function DemoSignIn({ onSignIn, onSelectRequester, selectedRole }: {
  onSignIn: (role: DemoRole) => void; onSelectRequester: () => void; selectedRole?: DemoRole;
}) {
  const [error, setError] = useState("");
  const accounts = selectedRole ? demoAccounts.filter(account => account.role === selectedRole) : demoAccounts;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim().toLowerCase();
    const account = accounts.find(entry => entry.email === email && entry.password === fields.get("password"));
    if (account) onSignIn(account.role);
    else setError("That demo email and password do not match. Choose an account below to fill the form.");
  }

  return <section className="panel stack narrow" aria-labelledby="demo-sign-in">
    <h2 id="demo-sign-in">{selectedRole === "staff" ? "Institution sign-in" : selectedRole ? demoRoles[selectedRole].label + " sign-in" : "Choose an account"}</h2>
    <form className="stack" onSubmit={submit} autoComplete="off">
      <label>Demo email<input name="email" type="email" required maxLength={150}/></label>
      <label>Demo password<input name="password" type="password" required maxLength={128}/></label>
      <button className="button primary fit">Sign in to Demo <ArrowRight size={17}/></button>
      <div className="button-row" aria-label="Fill in a demo account">
        {accounts.map(account => <button key={account.role} type="button" className="button compact outline" onClick={event => {
          const form = event.currentTarget.form;
          if (!form) return;
          const email = form.elements.namedItem("email");
          const password = form.elements.namedItem("password");
          if (email instanceof HTMLInputElement) email.value = account.email;
          if (password instanceof HTMLInputElement) password.value = account.password;
          setError("");
        }}>{selectedRole ? "Fill demo credentials" : account.label}</button>)}
      </div>
    </form>
    {selectedRole ? <Link className="text-link fit" href={demoRoles[selectedRole].realAccess}>Use a workspace account</Link>
      : <button className="text-link fit" type="button" onClick={onSelectRequester}>Requester</button>}
    {error && <Notice bad>{error}</Notice>}
  </section>;
}
