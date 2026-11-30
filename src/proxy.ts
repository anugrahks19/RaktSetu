import { NextResponse, type NextRequest } from "next/server";
import { connectedWorkspaceEnabled, publicWorkspaceEnabled, sandboxRequestAllowed, settings } from "@/server/access";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

export function proxy(request: NextRequest) {
  if (publicWorkspaceEnabled() || connectedWorkspaceEnabled()) return NextResponse.next();
  if (process.env.RAKTSETU_PILOT_PASSWORD === undefined) return NextResponse.next();
  const config = settings();
  if (request.headers.get("host") !== config.origin.host) {
    return new NextResponse("Open the private pilot at its assigned address.", { status: 404, headers: privateHeaders });
  }
  if (!sandboxRequestAllowed(config, request.headers)) {
    return new NextResponse("Sign in with your private RaktSetu pilot credentials. Use synthetic data only.", {
      status: 401,
      headers: { ...privateHeaders, "WWW-Authenticate": 'Basic realm="RaktSetu private pilot"' },
    });
  }
  const response = NextResponse.next();
  for (const [name, value] of Object.entries(privateHeaders)) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static/|api/health$|api/ready$).*)"],
};
