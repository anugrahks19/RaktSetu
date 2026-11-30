
import type { Metadata } from "next";
import { connection } from "next/server";
import "@fontsource-variable/manrope";
import "./globals.css";
import { Shell } from "@/components/shell";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled } from "@/server/access";

export const metadata: Metadata = {
  title: { default: "RaktSetu — One Voice. A Bridge to Life.", template: "%s | RaktSetu" },
  description: "Voice-first blood request coordination sandbox.",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const connected = connectedWorkspaceEnabled();
  // Hosted account builds use a fixed workspace mode, so the entry screens can be prerendered.
  if (process.env.VERCEL !== "1" || !connected) await connection();
  return <html lang="en-IN"><body><Shell publicWorkspace={publicWorkspaceEnabled()} connected={connected}>{children}</Shell></body></html>;
}
