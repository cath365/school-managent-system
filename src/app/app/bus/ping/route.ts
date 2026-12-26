import { requireSchool } from "@/lib/core";
import { DRIVE_ROLES } from "@/lib/bus";
import { recordPosition } from "@/lib/bus-live";
import { isUuid } from "@/lib/format";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Where the bus is now, from the driver's phone on Drive the bus. */
export async function POST(req: Request) {
  const ctx = await requireSchool({ roles: DRIVE_ROLES, module: "transport" });
  if (ctx.supportBy) return Response.json({ ok: false, why: "support visit" }, { status: 403 }); // a support visit must not move the bus
  let b: Record<string, unknown> = {}; try { b = JSON.parse((await req.text()).slice(0, 2000)) ?? {}; } catch { /* checked below */ }
  const trip = typeof b.trip === "string" && isUuid(b.trip) ? b.trip : null; if (!trip) return Response.json({ ok: false, why: "no trip" }, { status: 400 });
  const r = await recordPosition(ctx, trip, { lat: num(b.lat) ?? NaN, lng: num(b.lng) ?? NaN, accuracy: num(b.accuracy), speed: num(b.speed) });
  return Response.json(r, { status: r.ok || "ended" in r ? 200 : 400 });
}
