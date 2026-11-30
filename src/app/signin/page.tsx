
import { SignIn } from "@/components/signin";
import { RequesterSignIn } from "@/components/requester-signin";
import { connectedWorkspaceEnabled } from "@/server/access";
import { uuid } from "@/lib/domain";

const requesterPaths: Record<string, string> = {
  voice: "/request/new?mode=voice", typed: "/request/new", review: "/request/new#resume",
  upload: "/request/new?mode=upload", requests: "/requests",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string; as?: string }> }) {
  const { next, mode, as } = await searchParams;
  const returnTo = typeof next === "string" ? next : "";
  const requesterPath = Object.hasOwn(requesterPaths, returnTo) ? requesterPaths[returnTo] : undefined;
  if (connectedWorkspaceEnabled() && (mode === "requester" || (requesterPath && !mode))) {
    const requestId = returnTo.startsWith("request:") ? uuid.safeParse(returnTo.slice(8)).data : undefined;
    return <RequesterSignIn destination={requestId ? "/requests/" + requestId : requesterPath ?? requesterPaths.voice}/>;
  }
  return <SignIn next={returnTo} audience={as === "donor" || as === "staff" || as === "admin" ? as : undefined}
    initialMode={mode === "invite" || mode === "donor" ? mode : undefined}/>;
}
