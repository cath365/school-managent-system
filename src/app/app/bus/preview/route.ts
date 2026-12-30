import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool } from "@/lib/core";
import { DRIVE_ROLES, busKind, isPoint } from "@/lib/bus";
import { previewTrip } from "@/lib/bus-plan";
import { isUuid } from "@/lib/format";

/** The roads to choose from before a trip starts, on Drive the bus: nothing is saved and nobody is told. */
export async function GET(req: Request) {
  const ctx = await requireSchool({ roles: DRIVE_ROLES, module: "transport" }); const q = new URL(req.url).searchParams; const id = q.get("route") ?? "", [lat, lng] = [Number(q.get("lat") || NaN), Number(q.get("lng") || NaN)];
  const [route] = isUuid(id) ? await ctx.db.select({ id: s.routes.id }).from(s.routes).where(and(eq(s.routes.id, id), eq(s.routes.schoolId, ctx.sid))) : [];
  const got = route && isPoint(lat, lng) ? await previewTrip(ctx.db, ctx.sid, ctx.today, route.id, busKind(q.get("kind")), { lat, lng }, ctx.lang) : null;
  return Response.json(got ?? { none: true }, { headers: { "cache-control": "no-store" } });
}
