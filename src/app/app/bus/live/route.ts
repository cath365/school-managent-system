import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { liveFor } from "@/lib/bus-live";

/** The buses this person may watch, asked every few seconds by Where is the bus. */
export async function GET() {
  const ctx = await requireSchool(guard("bus"));
  return Response.json(await liveFor(ctx), { headers: { "Cache-Control": "no-store" } });
}
