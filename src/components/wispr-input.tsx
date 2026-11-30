"use client";

import { useRef, useSyncExternalStore } from "react";
import { ArrowDown, ArrowUpRight, AudioLines } from "lucide-react";
import { components, dateLabel, type Draft } from "@/lib/domain";

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function WisprInput({ onCheck, onTextChange, initialText = "", disabled = false }: {
  onCheck: (text: string) => void | Promise<boolean>; onTextChange?: (text: string) => void; initialText?: string; disabled?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  return <section className="panel stack wispr-input" aria-labelledby="wispr-title">
    <div className="panel-title"><AudioLines size={22}/><h2 id="wispr-title">Dictate with Wispr Flow</h2></div>
    <p className="muted">Tap the request field and use the Flow bubble or desktop shortcut. {onTextChange ? "The review previews your words when they arrive. Select Check details to keep them." : "When the words appear, select Check details."} You can also type or paste.</p>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const transcript = field.current?.value.trim();
      if (transcript) {
        const accepted = await onCheck(transcript);
        if (accepted !== false && onTextChange && field.current?.value.trim() === transcript) field.current.value = "";
      }
      else field.current?.focus();
    }}>
      <label>Request transcript
        <textarea id="wispr-transcript" ref={field} rows={4} maxLength={3000} defaultValue={initialText} required disabled={disabled}
          onChange={onTextChange ? event => onTextChange(event.currentTarget.value) : undefined}
          placeholder="Include blood group, component, units and when it is needed."/>
      </label>
      <div className="button-row">
        <button className="button primary" disabled={!ready || disabled}>Check details <ArrowDown size={16}/></button>
        <a className="text-link" href="https://docs.wisprflow.ai/articles/3152211871-setup-guide">Set up Wispr Flow <ArrowUpRight size={15}/></a>
      </div>
    </form>
  </section>;
}

export function DraftDetails({ draft, hospital }: { draft: Draft; hospital?: string }) {
  return <dl className="draft-details">
    <div><dt>Blood group</dt><dd>{draft.bloodGroup ?? "Needs confirmation"}</dd></div>
    <div><dt>Blood component</dt><dd>{draft.component ? components[draft.component] : "Needs confirmation"}</dd></div>
    <div><dt>Units</dt><dd>{draft.units ?? "Needs confirmation"}</dd></div>
    <div><dt>Hospital</dt><dd>{hospital ?? "Confirm with the treating team"}</dd></div>
    <div><dt>Deadline (IST)</dt><dd>{draft.deadline ? dateLabel(draft.deadline) : "Confirm the exact time"}</dd></div>
  </dl>;
}
