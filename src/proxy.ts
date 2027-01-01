import { NextResponse, type NextRequest } from "next/server";

/**
 * Remembers which app page was asked for, so someone who opens a shared link while signed out
 * comes back to that page after signing in (see backQuery in lib/core).
 */
export function proxy(request: NextRequest) {
  const own = request.nextUrl.pathname.match(/^\/(fr|sw|zambia)\/?$/)?.[1];
  if (own) { // the home page in French or Swahili; who comes in there goes on in that language, unless they chose another before. The page for Zambia is in English and changes no one's choice
    const headers = new Headers(request.headers); headers.set("x-page-lang", own === "zambia" ? "en" : own); const res = NextResponse.next({ request: { headers } });
    if (own !== "zambia" && !request.cookies.has("lang")) res.cookies.set("lang", own, { path: "/", maxAge: 31536000, sameSite: "lax" }); return res;
  }
  if (request.method !== "GET") return NextResponse.next();
  const url = request.nextUrl; const query = new URLSearchParams(url.search); query.delete("_rsc");
  const headers = new Headers(request.headers); const q = query.toString();
  headers.set("x-return-to", url.pathname + (q ? `?${q}` : ""));
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ["/app/:path*", "/platform/:path*", "/fr", "/sw", "/zambia"] };
