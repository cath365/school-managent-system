import type { Jam } from "@/db/schema";
import type { Point } from "./bus";
import { readGuide, type Guide } from "./bus-guide";

/* The roads: the way through the pick-up points, the fastest order, other ways to the next stop, and how long each takes, from a routing
   service. Without one, lib/bus.ts guesses from the straight line. MAPBOX_TOKEN uses Mapbox, which knows the traffic (Zambia included) and is
   free up to 100,000 ways a month, then paid. ROUTING_URL is any OSRM server: your own, or https://router.project-osrm.org to try it out
   (that one is a demo, not for a live school); it knows the roads but not the traffic. Both answer the same way. */

export type Road = { s: number; m: number; d?: number }; // seconds and metres by road; d: the straight line when asked, to follow the bus after
export type Way = { line: [number, number][]; legs: number[]; dists?: number[]; jams?: Jam[]; late?: number; via?: string; guide?: Guide; base?: number[]; known?: number; usual?: number; own?: boolean }; // late: seconds more than usual. The last four: lib/bus-learned.ts
export const ROADS_EVERY_MS = 60_000; // asked again at most once a minute a trip
export const ROADS_FRESH_MS = 3 * 60_000; // older than this, the straight-line guess is shown instead
const MAX_POINTS = 50; // pick-up points asked at once, nearest first
const MAX_LINE = 1500; // points of line kept
const MAX_ORDER = 12; // places the service puts in order at once

/** Which service answers, if any: `base` for the minutes to each point, `way` for the road through them, `trip` for the best order. */
export function routing(): { kind: "mapbox" | "osrm"; base: string; way: string; trip: string; token?: string; chunk: number; stops: number } | null {
  const token = process.env.MAPBOX_TOKEN?.trim(); const at = process.env.MAPBOX_TEST_URL?.trim() || "https://api.mapbox.com"; // the test address: tests/routing-stub.mjs
  if (token) return { kind: "mapbox", base: `${at}/directions-matrix/v1/mapbox/driving`, way: `${at}/directions/v5/mapbox/driving-traffic`, trip: `${at}/optimized-trips/v1/mapbox/driving-traffic`, token, chunk: 24, stops: 25 };
  const url = process.env.ROUTING_URL?.trim().replace(/\/+$/, ""); if (url && /^https?:\/\//.test(url)) return { kind: "osrm", base: `${url}/table/v1/driving`, way: `${url}/route/v1/driving`, trip: `${url}/trip/v1/driving`, chunk: 99, stops: 100 };
  return null;
}
const coords = (points: Point[]) => points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
async function ask(url: string, q: Record<string, string>, token?: string): Promise<unknown> {
  try { const res = await fetch(`${url}?${new URLSearchParams({ ...q, ...(token && { access_token: token }) })}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }); return res.ok ? await res.json() : null; } catch { return null; }
}

/** The road through the points in order: the line to draw, the seconds of each part, and the traffic. null without a service, or with no answer. */
export async function roadWay(points: Point[]): Promise<Way | null> {
  const r = routing(); if (!r || points.length < 2 || points.length > 100) return null;
  const parts: Point[][] = []; for (let i = 0; i < points.length - 1; i += r.stops - 1) parts.push(points.slice(i, i + r.stops)); // a long way in pieces, each starting where the last one ended
  const got = await Promise.all(parts.map(async (p) => readWay(await ask(`${r.way}/${coords(p)}`, { overview: "full", geometries: "geojson", steps: "false", ...(r.kind === "mapbox" && { annotations: "congestion" }) }, r.token), p.length - 1)));
  if (got.some((x) => !x)) return null; const ways = got as Way[]; return ways.length === 1 ? ways[0] : joinWays(ways);
}
const joinWays = (ways: Way[]): Way => {
  const line: [number, number][] = [], jams: Jam[] = [];
  for (const w of ways) { const from = line.length; line.push(...w.line); for (const [l, a, b] of w.jams ?? []) jams.push([l, a + from, b + from]); }
  return { line, legs: ways.flatMap((w) => w.legs), ...(ways.every((w) => w.dists) && { dists: ways.flatMap((w) => w.dists!) }), ...(ways.every((w) => w.jams) && { jams }), ...(ways.every((w) => w.late !== undefined) && { late: ways.reduce((n, w) => n + w.late!, 0) }) };
};

/** The ways from the bus to one place, the fastest first: at most three, each with its turns and the sentences to say (English or French). `dir`: the way
    the bus faces, so it isn't told to turn round. Empty without a service. */
export async function waysTo(from: Point & { dir?: number | null }, to: Point, lang = "en"): Promise<Way[]> {
  const r = routing(); if (!r) return [];
  const j = await ask(`${r.way}/${coords([from, to])}`, { overview: "full", geometries: "geojson", steps: "true", alternatives: "true", ...(typeof from.dir === "number" && { bearings: `${Math.round(from.dir) % 360},60;` }), ...(r.kind === "mapbox" && { annotations: "congestion", voice_instructions: "true", voice_units: "metric", language: lang === "fr" ? "fr" : "en" }) }, r.token);
  if (typeof from.dir === "number" && !(j as { routes?: unknown[] } | null)?.routes?.length) return waysTo({ lat: from.lat, lng: from.lng }, to, lang); // no road that way: any way
  const n = Math.min(3, (j as { routes?: unknown[] } | null)?.routes?.length ?? 0);
  return Array.from({ length: n }, (_, i) => { const w = readWay(j, 1, i); const guide = readGuide((j as { routes: { legs?: { steps?: Parameters<typeof readGuide>[0] }[] }[] }).routes[i].legs?.[0]?.steps); return w && guide ? { ...w, guide } : w; }).filter((w): w is Way => !!w).sort((a, b) => a.legs[0] - b.legs[0]);
}

/** The way along a road the bus took before, with its turns: the service is led through a few places on that road. null when it can't. */
export async function viaWay(from: Point & { dir?: number | null }, to: Point, line: [number, number][], lang = "en"): Promise<Way | null> {
  const r = routing(); if (!r || line.length < 3) return null; const inner = line.slice(1, -1); const n = Math.min(8, inner.length);
  const pts: Point[] = [from, ...Array.from({ length: n }, (_, i) => inner[Math.floor(((i + 0.5) * inner.length) / n)]).map(([lat, lng]) => ({ lat, lng })), to];
  const j = await ask(`${r.way}/${coords(pts)}`, { overview: "full", geometries: "geojson", steps: "true", waypoints: `0;${pts.length - 1}`, ...(r.kind === "mapbox" && { annotations: "congestion", voice_instructions: "true", voice_units: "metric", language: lang === "fr" ? "fr" : "en" }) }, r.token);
  const w = readWay(j, 1); if (!w) return null; const guide = readGuide((j as { routes: { legs?: { steps?: Parameters<typeof readGuide>[0] }[] }[] }).routes[0].legs?.[0]?.steps); return guide ? { ...w, guide } : w;
}

/** The order the service finds fastest, from the first point: to the last one (`end`), or round and back. Positions in `points`; null when it can't say. */
export async function roadOrder(points: Point[], end: boolean): Promise<number[] | null> {
  const r = routing(); if (!r || points.length < (end ? 4 : 3) || points.length > MAX_ORDER) return null; // fewer: there is only one order
  return readOrder(await ask(`${r.trip}/${coords(points)}`, { source: "first", ...(end ? { destination: "last", roundtrip: "false" } : { roundtrip: "true" }), overview: "false" }, r.token), points.length);
}
/** The answer of the best-order question: each point says which place in the way it has. */
export function readOrder(j: unknown, n: number): number[] | null {
  const x = j as { code?: string; waypoints?: { waypoint_index?: number }[] } | null; if (x?.code !== "Ok" || x.waypoints?.length !== n) return null;
  const at = x.waypoints.map((w) => w.waypoint_index ?? -1); if ([...at].sort((a, b) => a - b).some((v, i) => v !== i)) return null;
  return at.map((_, i) => at.indexOf(i));
}

const LEVEL: Record<string, number> = { moderate: 1, heavy: 2, severe: 3 };
/** The answer of OSRM's or Mapbox's route question. At most 1,500 points of line, so it stays small. */
export function readWay(j: unknown, legs: number, which = 0): Way | null {
  const x = j as { code?: string; routes?: { duration?: number; duration_typical?: number; geometry?: { coordinates?: [number, number][] }; legs?: { duration?: number; distance?: number; summary?: string; annotation?: { congestion?: string[] } }[] }[] } | null;
  const route = x?.code === "Ok" ? x.routes?.[which] : undefined; const c = route?.geometry?.coordinates; if (!route || !Array.isArray(c) || c.length < 2) return null;
  const parts = route.legs ?? []; const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : NaN);
  const d = parts.map((l) => num(l.duration)); if (d.length !== legs || d.some(Number.isNaN)) return null;
  const step = Math.max(1, Math.ceil(c.length / MAX_LINE)); const line = c.filter((_, i) => i % step === 0 || i === c.length - 1).map(([lng, lat]) => [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6] as [number, number]);
  const dists = parts.map((l) => num(l.distance)); const cong = parts.flatMap((l) => l.annotation?.congestion ?? []); const jams: Jam[] = [];
  const known = cong.length === c.length - 1 && cong.filter((x) => x !== "unknown").length > cong.length / 2; // in Zambia Mapbox's times follow the traffic, but it doesn't say which stretch is slow: then no colours, and never "light traffic"
  if (known) cong.forEach((name, i) => { // one word for each piece of the full line
    const l = LEVEL[name]; if (!l) return; const a = Math.floor(i / step), b = Math.min(line.length - 1, Math.max(a + 1, Math.ceil((i + 1) / step))); const last = jams.at(-1);
    if (last && last[0] === l && last[2] >= a) last[2] = b; else jams.push([l, a, b]);
  });
  const late = num(route.duration) - num(route.duration_typical); const via = parts.length === 1 ? parts[0].summary?.trim() : "";
  return { line, legs: d, ...(!dists.some(Number.isNaN) && { dists }), ...(known && { jams }), ...(!Number.isNaN(late) && { late }), ...(via && { via }) };
}

/** One answer: durations and distances from the first point (the bus) to the others. null for a point no road reaches. */
export function readMatrix(j: unknown, n: number): (Road | null)[] | null {
  const x = j as { code?: string; durations?: (number | null)[][]; distances?: (number | null)[][] };
  if (!x || x.code !== "Ok" || !Array.isArray(x.durations?.[0])) return null;
  const d = x.durations![0], m = x.distances?.[0] ?? [];
  return Array.from({ length: n }, (_, i) => { const s = d[i + 1], dist = m[i + 1]; return typeof s === "number" && Number.isFinite(s) ? { s: Math.round(s), m: Math.round(typeof dist === "number" ? dist : 0) } : null; });
}

/** By road from the bus to each point, in the order given. null when no service is set or it didn't answer. */
export async function roadTimes(from: Point, to: Point[]): Promise<(Road | null)[] | null> {
  const r = routing(); if (!r || !to.length) return r && !to.length ? [] : null;
  const out: (Road | null)[] = [];
  for (let i = 0; i < Math.min(to.length, MAX_POINTS); i += r.chunk) {
    const part = to.slice(i, Math.min(i + r.chunk, MAX_POINTS));
    const got = readMatrix(await ask(`${r.base}/${coords([from, ...part])}`, { sources: "0", annotations: "duration,distance" }, r.token), part.length); if (!got) return null; out.push(...got);
  }
  while (out.length < to.length) out.push(null);
  return out;
}
