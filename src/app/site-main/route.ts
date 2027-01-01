import { ownRoute } from "@/lib/domain";

/** Sends someone from a school's own address to a page of the platform, such as signing in. src/proxy.ts shows this in place of that page:
    a redirect made in the proxy itself can be shortened to "/login" by Next.js, which would lead back to the school's address for ever.
    The page comes in a header, because req.url here can be the address the visitor asked for instead of the one the proxy changed it to. */
export function GET(req: Request) {
  const to = req.headers.get("x-main-page") ?? ""; const main = process.env.APP_URL;
  if (!main || ownRoute(to.split("?")[0]) !== "main") return new Response("Not found", { status: 404 }); // only this system's own pages, never another website
  return new Response(null, { status: 307, headers: { Location: new URL(to, main).href, "Cache-Control": "no-store" } });
}
