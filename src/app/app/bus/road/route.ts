import { requireSchool, underLimit } from "@/lib/core";
import { isPoint, straightLegs } from "@/lib/bus";
import { guard } from "@/lib/nav";
import { waysTo } from "@/lib/routing";

/** The ways from one place to another, on Find the way: at most three, the fastest first, with their turns. Nothing is saved and nobody is told. */
export async function GET(req: Request) {
  const ctx = await requireSchool(guard("bus/go")); const q = new URL(req.url).searchParams; const at = (k: string) => { const [lat, lng] = (q.get(k) ?? "").split(",").map((x) => (x ? Number(x) : NaN)); return isPoint(lat, lng) ? { lat, lng } : null; };
  const from = at("from"), to = at("to"), dir = q.get("dir") ? Number(q.get("dir")) : NaN; const answer = (x: object, status = 200) => Response.json(x, { status, headers: { "cache-control": "no-store" } }); if (!from || !to) return answer({ ways: [] }, 400);
  const ways = (await underLimit(`road:${ctx.user.id}`, 120, 10)) ? await waysTo({ ...from, dir: dir >= 0 && dir < 360 ? dir : null }, to, ctx.lang) : [];
  return answer(ways.length ? { ways, road: true } : { ways: [{ line: [[from.lat, from.lng], [to.lat, to.lng]], legs: straightLegs([from, to]) }], road: false }); // no road service, or no road: a straight line, said to be a guess
}
