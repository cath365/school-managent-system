import { eq } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool, underLimit } from "@/lib/core";
import { FIND_ROLES, isPoint } from "@/lib/bus";
import { atHome, findPlaces, nameOf, townOf } from "@/lib/places";

/** Places by name, for the search boxes of the bus maps: ?q=mtendere east. Nearest first when names are alike: near the phone (lat, lng), else near the school.
    Without q, the name of the place at lat, lng. */
export async function GET(req: Request) {
  const ctx = await requireSchool({ roles: FIND_ROLES, module: "transport" }); const p = new URL(req.url).searchParams; const q = (p.get("q") ?? "").slice(0, 80); const [lat, lng] = ["lat", "lng"].map((k) => (p.get(k) ? Number(p.get(k)) : NaN)); const here = isPoint(lat, lng) ? { lat, lng } : null;
  const answer = (x: object) => Response.json(x, { headers: { "cache-control": "no-store" } }); if (!q) return answer({ name: here && nameOf(here) });
  const [x] = await ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng, city: s.schools.city, country: s.schools.country, currency: s.schools.currency }).from(s.schools).where(eq(s.schools.id, ctx.sid));
  const near = here ?? (x.lat !== null && x.lng !== null ? { lat: x.lat, lng: x.lng } : townOf(x.city));
  return answer({ places: await findPlaces(q, near, atHome(x, near), () => underLimit(`places:${ctx.user.id}`, 200, 10)) });
}
