import { requireSchool } from "@/lib/core";
import { DRIVE_ROLES } from "@/lib/bus";
import { driverWay } from "@/lib/bus-live";
import { isUuid } from "@/lib/format";

/** The best way now for the driver's own trip, on Drive the bus. ?choices=1 also looks for other ways to the next stop. */
export async function GET(req: Request) {
  const ctx = await requireSchool({ roles: DRIVE_ROLES, module: "transport" }); const q = new URL(req.url).searchParams; const trip = q.get("trip") ?? "";
  const way = isUuid(trip) ? await driverWay(ctx, trip, q.get("choices") === "1") : null;
  return Response.json(way ?? { gone: true }, { headers: { "cache-control": "no-store" } });
}
