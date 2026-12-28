import { NextResponse, type NextRequest } from "next/server";

/**
 * Remembers which app page was asked for, so someone who opens a shared link while signed out
 * comes back to that page after signing in (see backQuery in lib/core).
 */
export function proxy(request: NextRequest) {
  if (request.method !== "GET") return NextResponse.next();
  const url = request.nextUrl; const query = new URLSearchParams(url.search); query.delete("_rsc");
  const headers = new Headers(request.headers); const q = query.toString();
  headers.set("x-return-to", url.pathname + (q ? `?${q}` : ""));
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ["/app/:path*", "/platform/:path*"] };
