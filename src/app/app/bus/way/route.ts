import { requireSchool } from "@/lib/core";
import { DRIVE_ROLES, isPoint } from "@/lib/bus";
import { driverWay } from "@/lib/bus-live";
import { isUuid } from "@/lib/format";

/** The best way now for the driver's own trip, on Drive the bus. ?choices=1 also looks for other ways to the next stop. */
export async function GET(req: Request) {
  const ctx = await requireSchool({ roles: DRIVE_ROLES, module: "transport" }); const q = new URL(req.url).searchParams; const trip = q.get("trip") ?? "";
  const [lat, lng, dir] = ["lat", "lng", "dir"].map((k) => (q.get(k) ? Number(q.get(k)) : NaN)); const at = isPoint(lat, lng) ? { lat, lng, dir: dir >= 0 && dir < 360 ? dir : null } : null; // where the phone is this moment, newer than the last position sent
  const way = isUuid(trip) ? await driverWay(ctx, trip, q.get("choices") === "1", at) : null;
  return Response.json(way ?? { gone: true }, { headers: { "cache-control": "no-store" } });
}
