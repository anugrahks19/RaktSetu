
"use client";
import { Notice, PageHeading } from "@/components/shell";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="container page"><PageHeading label="Service status" title="Coordination is unavailable"/><Notice bad>Contact the treating hospital directly for time-sensitive help.</Notice><button className="button primary" onClick={reset}>Try again</button></section>;
}
