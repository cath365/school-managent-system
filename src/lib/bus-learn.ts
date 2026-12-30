import { metres, type Point } from "./bus";
import { onLine, sameWay } from "./bus-guide";

/* What the bus learns from its own trips. Each part of a trip that was really driven, from one stop to the next, is kept: how long it took, how long the
   routing service said, how long the bus stood at the stop, and the road it took. Mornings and afternoons apart, and never across schools. From these come
   truer minutes, the road the drivers use, the places that are slow at that time, and the order that was quickest. Pure rules; the database part is bus-learned.ts. */

export type LegPoint = [lat: number, lng: number, sec: number];
/** The part of the trip the bus is on now: `from` where it began, `since` when the bus came there, `last` the newest position (epoch seconds). */
export type OpenLeg = { from: [number, number]; since: number; last: number; pts: LegPoint[]; bad?: boolean };
export type DrivenLeg = { from: [number, number]; to: [number, number]; seconds: number; wait: number; metres: number; line: LegPoint[] };
export type Known = { trip: string; from: Point; to: Point; seconds: number; est: number | null; road: boolean; wait: number };

export const ENOUGH = 5; // drives of the same part before its own time counts
export const ENOUGH_ROUTE = 10; // drives of any part of the route before the route's usual difference counts for the parts not known yet
export const ENOUGH_ROAD = 3; // drives on the same road before it is suggested
export const KEEP = 10; // drives kept of each part
export const SAME = 100; // metres: the same stop
const LEFT = 60; // metres from the stop: the bus has left it
const LOST_S = 180; // no position for this long: that part isn't learned
const MAX_PTS = 500, KEEP_PTS = 120;

const P = ([lat, lng]: readonly number[]): Point => ({ lat, lng });
export const middle = (x: number[]) => { const o = [...x].sort((a, b) => a - b), n = o.length; return n % 2 ? o[(n - 1) / 2] : (o[n / 2 - 1] + o[n / 2]) / 2; };
const thin = (pts: LegPoint[], max: number) => { const k = Math.ceil(pts.length / max); return k < 2 ? pts : pts.filter((_, i) => i % k === 0 || i === pts.length - 1); };

/** One position: the part of the trip goes on, or ends at `reached`, the stop the bus is at now. `begin`: where the trip started, while no stop was reached. */
export function nextLeg(leg: OpenLeg | null, p: Point & { accuracy?: number | null }, t: number, reached: [number, number] | null, begin: [number, number] | null): { leg: OpenLeg | null; driven: DrivenLeg | null } {
  const here: LegPoint = [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lng * 1e5) / 1e5, t]; const fresh = (from: [number, number]): OpenLeg => ({ from, since: t, last: t, pts: [here] });
  if (!leg) return { leg: reached ? fresh(reached) : begin && metres(P(begin), p) <= 200 ? fresh(begin) : null, driven: null };
  if (t < leg.last) return { leg, driven: null };
  const bad = leg.bad || t - leg.last > LOST_S; const last = leg.pts.at(-1)!;
  if (reached && metres(P(reached), P(leg.from)) > SAME) {
    const line = thin([...leg.pts, here], KEEP_PTS); const start = line[0][2], seconds = t - start; const long = line.slice(1).reduce((n, x, i) => n + metres(P(line[i]), P(x)), 0);
    const ok = !bad && seconds >= 10 && seconds <= 7200 && long / seconds < 40; // faster than 144 km/h: the positions jumped
    return { leg: fresh(reached), driven: ok ? { from: leg.from, to: reached, seconds, wait: Math.max(0, start - leg.since), metres: Math.round(long), line: line.map(([a, b, s]) => [a, b, s - start]) } : null };
  }
  if ((p.accuracy ?? 0) > LEFT) return { leg: { ...leg, last: t, ...(bad && { bad }) }, driven: null };
  const stands = metres(P(leg.from), p) <= LEFT && leg.pts.every((x) => metres(P(leg.from), P(x)) <= 200); // still at the stop: the clock starts when it leaves
  if (stands) return { leg: { from: leg.from, since: leg.since, last: t, pts: [here] }, driven: null };
  const pts = metres(P(last), p) < 15 ? leg.pts : thin([...leg.pts, here], MAX_PTS);
  return { leg: { ...leg, last: t, pts, ...(bad && { bad }) }, driven: null };
}

const near = (a: Point, b: Point) => metres(a, b) <= SAME;
const within = (k: number) => Math.min(2.5, Math.max(0.5, k));
/** How the route's real times compare with what was said: 1.3 is 30% longer. 1 until enough is known. Compared only with the same kind of guess (by road, or straight lines). */
export function usualFactor(known: Known[], road: boolean, from?: Point, to?: Point): number {
  const all = known.filter((k) => k.road === road && k.est !== null && k.est >= 20); const rate = (x: Known[]) => within(middle(x.map((k) => k.seconds / k.est!)));
  const same = from && to ? all.filter((k) => near(k.from, from) && near(k.to, to)) : []; if (same.length >= ENOUGH) return rate(same); return all.length >= ENOUGH_ROUTE ? rate(all) : 1;
}
/** How long the bus usually stands at a stop, in seconds. 0 until enough is known. */
export function usualWait(known: Known[], at: Point): number {
  const here = known.filter((k) => near(k.from, at)); const x = here.length >= ENOUGH ? here : known.length >= ENOUGH_ROUTE ? known : []; return x.length ? Math.min(300, Math.round(middle(x.map((k) => k.wait)))) : 0;
}
/** The seconds of each part of a way as this bus really drives it, standing at the stops included. `from`: where the first part began, when the bus is already on it. */
export function realLegs(known: Known[], points: Point[], legs: number[], road: boolean, from: Point = points[0]): number[] {
  return known.length ? legs.map((s, i) => Math.round(s * usualFactor(known, road, i ? points[i] : from, points[i + 1])) + (i ? usualWait(known, points[i]) : 0)) : legs;
}

export type Drive = { trip: string; line: LegPoint[] };
export type UsedRoad = { line: [number, number][]; seconds: number; n: number };
/** The roads the bus took from here to a place, on its past drives: the same road counted together, the rest of the way from where the bus is now. */
export function usedRoads(drives: Drive[], from: Point): UsedRoad[] {
  const groups: { line: [number, number][]; secs: number[] }[] = [];
  for (const { line } of drives) {
    const flat = line.map(([a, b]) => [a, b] as [number, number]); const at = onLine(flat, from); if (at.off > LEFT && !(at.off <= 200 && at.at < 50)) continue; // this drive didn't pass here
    let k = 0, long = 0; while (k < line.length - 2 && long + metres(P(line[k]), P(line[k + 1])) <= at.at) { long += metres(P(line[k]), P(line[k + 1])); k++; }
    const part = metres(P(line[k]), P(line[k + 1])) || 1; const t = line[k][2] + (line[k + 1][2] - line[k][2]) * Math.min(1, (at.at - long) / part);
    const rest: [number, number][] = [[from.lat, from.lng], ...flat.slice(k + 1)]; const secs = line.at(-1)![2] - t; if (rest.length < 2 || secs < 1) continue;
    const g = groups.find((x) => sameRoad(x.line, rest)); if (g) g.secs.push(secs); else groups.push({ line: rest, secs: [secs] });
  }
  return groups.map((g) => ({ line: g.line, seconds: Math.round(middle(g.secs)), n: g.secs.length })).filter((g) => g.n >= ENOUGH_ROAD).sort((a, b) => a.seconds - b.seconds);
}
/** Two lines on the same road: each runs along the other. */
export const sameRoad = (a: [number, number][], b: [number, number][]) => sameWay(a, b) >= 0.8 && sameWay(b, a) >= 0.8;

export type SlowPlace = { lat: number; lng: number; s: number };
/** Places on the road where the bus lost time on most of its drives past them, the worst first: at least 3 trips. Not at the stops themselves. */
export function slowPlaces(drives: Drive[]): SlowPlace[] {
  const found: { trip: string; at: Point; s: number }[] = [];
  for (const { trip, line } of drives) {
    const ends = [P(line[0]), P(line.at(-1)!)]; let a = 0, long = 0; const mine: typeof found = [];
    for (let i = 1; i < line.length; i++) {
      long += metres(P(line[i - 1]), P(line[i])); if (long < 100) continue; const sec = line[i][2] - line[a][2], extra = sec - long / 8; // 8 metres a second is about 29 km/h
      const at = { lat: (line[a][0] + line[i][0]) / 2, lng: (line[a][1] + line[i][1]) / 2 };
      if (long / Math.max(1, sec) < 2.2 && extra >= 45 && ends.every((e) => metres(e, at) > 120)) { const b = mine.at(-1); if (b && metres(b.at, at) < 250) b.s += extra; else mine.push({ trip, at, s: extra }); }
      a = i; long = 0;
    }
    found.push(...mine);
  }
  const out: (SlowPlace & { hits: typeof found })[] = [];
  for (const f of found) { const g = out.find((x) => metres(x, f.at) < 200); if (g) g.hits.push(f); else out.push({ ...f.at, s: 0, hits: [f] }); }
  const passed = (p: Point) => new Set(drives.filter((d) => onLine(d.line.map(([x, y]) => [x, y]), p).off <= 120).map((d) => d.trip)).size;
  return out.flatMap(({ lat, lng, hits }) => { const n = new Set(hits.map((h) => h.trip)).size; return n >= 3 && n * 2 >= passed({ lat, lng }) ? [{ lat, lng, s: Math.round(middle(hits.map((h) => h.s))) }] : []; }).sort((a, b) => b.s - a.s).slice(0, 5);
}
