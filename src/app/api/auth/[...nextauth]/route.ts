import { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { getRequestOrigin } from "@/lib/origin";

/**
 * Auth.js builds redirects, OAuth redirect_uri values and the callback-url cookie from the
 * request URL. Inside the container Next.js reports that as http://localhost:3000 (or
 * 0.0.0.0:3000), so rebuild it on the origin the browser actually used.
 */
function onPublicOrigin(req: NextRequest): NextRequest {
  const origin = getRequestOrigin(req.headers);
  if (!origin || origin === req.nextUrl.origin) return req;
  return new NextRequest(new URL(req.nextUrl.pathname + req.nextUrl.search, origin), req);
}

export const GET = (req: NextRequest) => handlers.GET(onPublicOrigin(req));
export const POST = (req: NextRequest) => handlers.POST(onPublicOrigin(req));
