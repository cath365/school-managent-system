import { getDb } from "@/db";
import { recordVisit } from "@/lib/visits";

/** Each public page reports itself here once it has opened in a browser, so robots that don't run pages aren't counted. */
export async function POST(req: Request) {
  let b: { path?: unknown; ref?: unknown; first?: unknown } = {}; try { b = JSON.parse((await req.text()).slice(0, 3000)) ?? {}; } catch { return new Response(null, { status: 204 }); }
  const h = req.headers; const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");
  try {
    await recordVisit(await getDb(), { path: text(b.path, 200), ref: text(b.ref, 500), first: b.first === true, ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local", ua: text(h.get("user-agent"), 400), country: h.get("x-vercel-ip-country"), host: (h.get("host") ?? "").split(":")[0].toLowerCase() });
  } catch (e) { console.error("visit", e); }
  return new Response(null, { status: 204 });
}
