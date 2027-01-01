import { NextResponse, type NextRequest } from "next/server";
import { ownHost, ownRoute } from "@/lib/domain";

/**
 * On the platform's own address: remembers which app page was asked for, so someone who opens a shared link
 * while signed out comes back to that page after signing in (see backQuery in lib/core).
 * On a school's own address (lib/domain): shows that school's website, and sends people who want to sign in to the platform.
 */
export function proxy(request: NextRequest) {
  const own = ownHost(request.headers.get("host"), process.env.APP_URL); if (own) return ownSite(request, own);
  const lang = request.nextUrl.pathname.match(/^\/(fr|sw|zambia)\/?$/)?.[1];
  if (lang) { // the home page in French or Swahili; who comes in there goes on in that language, unless they chose another before. The page for Zambia is in English and changes no one's choice
    const headers = new Headers(request.headers); headers.set("x-page-lang", lang === "zambia" ? "en" : lang); const res = NextResponse.next({ request: { headers } });
    if (lang !== "zambia" && !request.cookies.has("lang")) res.cookies.set("lang", lang, { path: "/", maxAge: 31536000, sameSite: "lax" }); return res;
  }
  if (request.method !== "GET" || !/^\/(app|platform)(\/|$)/.test(request.nextUrl.pathname)) return NextResponse.next();
  const url = request.nextUrl; const query = new URLSearchParams(url.search); query.delete("_rsc");
  const headers = new Headers(request.headers); const q = query.toString();
  headers.set("x-return-to", url.pathname + (q ? `?${q}` : ""));
  return NextResponse.next({ request: { headers } });
}
function ownSite(request: NextRequest, own: string) {
  const { pathname, search } = request.nextUrl; const kind = ownRoute(pathname); const to = request.nextUrl.clone();
  if (kind === "same") return NextResponse.next();
  if (kind === "main") { // to the platform, through app/site-main
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse(null, { status: 404 });
    const headers = new Headers(request.headers); headers.set("x-main-page", pathname + search); to.pathname = "/site-main"; to.search = ""; return NextResponse.rewrite(to, { request: { headers } });
  }
  to.pathname = `/s/${own}${pathname === "/" ? "" : pathname}`; return NextResponse.rewrite(to); // the page finds the school by this address: lib/site-data
}
// Pages other than the app's own need this only on a school's address, so it isn't run for them on the addresses Vercel gives.
export const config = { matcher: ["/app/:path*", "/platform/:path*", "/fr", "/sw", "/zambia", { source: "/((?!_next/).*)", missing: [{ type: "host", value: "(.*\\.vercel\\.app|localhost)" }] }] };
