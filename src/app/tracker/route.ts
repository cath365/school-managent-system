import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { readFixes, trackerFix } from "@/lib/tracker";

/* Where a GPS tracker is: the Traccar Client app, or a tracker box through the tracker relay (lib/tracker.ts, docs/gps-tracker.md).
   The app sends GET or POST with id, lat, lon, speed (knots), accuracy and timestamp; the relay adds key=TRACKER_KEY (or the X-Tracker-Key header).
   200 when the position was taken or isn't needed; 404 for a tracker no bus has, so the app shows it is set wrong. */

const same = (a: string, b: string) => { const x = createHash("sha256").update(a).digest(), y = createHash("sha256").update(b).digest(); return timingSafeEqual(x, y); };

async function take(req: Request) {
  const url = new URL(req.url); const body = req.method === "POST" ? (await req.text()).slice(0, 200_000) : "";
  const key = process.env.TRACKER_KEY?.trim() ?? ""; const sent = req.headers.get("x-tracker-key") ?? url.searchParams.get("key") ?? "";
  const relay = key.length >= 16 && !!sent && same(sent, key);
  if (sent && !relay) return new Response("The tracker key is wrong.", { status: 401 });
  const fixes = readFixes(url.searchParams, body).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!fixes.length) return new Response("No position in this request.", { status: 400 });
  const db = await getDb(); let known = false;
  for (const f of fixes) { const r = await trackerFix(db, f, relay); if (r.ok) known = true; else if (r.why === "relay") return new Response("A tracker box sends through the tracker relay.", { status: 403 }); else if (r.why === "off") known = true; }
  return known ? new Response("OK") : new Response("No school bus has this tracker.", { status: 404 });
}

export const GET = take;
export const POST = take;
