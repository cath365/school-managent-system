import type { Point } from "./bus";

/* How long the bus needs by road to each pick-up point, from a routing service. Without one, lib/bus.ts guesses from the straight line.
   MAPBOX_TOKEN uses Mapbox's Matrix API (free up to a monthly number of answers, then paid). ROUTING_URL is any OSRM server:
   your own, or https://router.project-osrm.org to try it out (that one is a demo, not for a live school). Both answer the same way. */

export type Road = { s: number; m: number; d?: number }; // seconds and metres by road; d: the straight line when asked, to follow the bus after
export const ROADS_EVERY_MS = 60_000; // asked again at most once a minute a trip
export const ROADS_FRESH_MS = 3 * 60_000; // older than this, the straight-line guess is shown instead
const MAX_POINTS = 50; // pick-up points asked at once, nearest first

/** Which service answers, if any: `base` for the minutes to each point, `way` for the road through them. */
export function routing(): { kind: "mapbox" | "osrm"; base: string; way: string; token?: string; chunk: number; stops: number } | null {
  const token = process.env.MAPBOX_TOKEN?.trim(); if (token) return { kind: "mapbox", base: "https://api.mapbox.com/directions-matrix/v1/mapbox/driving", way: "https://api.mapbox.com/directions/v5/mapbox/driving", token, chunk: 24, stops: 25 };
  const url = process.env.ROUTING_URL?.trim().replace(/\/+$/, ""); if (url && /^https?:\/\//.test(url)) return { kind: "osrm", base: `${url}/table/v1/driving`, way: `${url}/route/v1/driving`, chunk: 99, stops: 100 };
  return null;
}

/** The road through the points in order: the line to draw, and the seconds of each part. null without a service, or with no answer. */
export async function roadWay(points: Point[]): Promise<{ line: [number, number][]; legs: number[] } | null> {
  const r = routing(); if (!r || points.length < 2 || points.length > r.stops) return null;
  const q = new URLSearchParams({ overview: "full", geometries: "geojson", steps: "false", ...(r.token && { access_token: r.token }) });
  try {
    const res = await fetch(`${r.way}/${points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";")}?${q}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }); if (!res.ok) return null;
    return readWay(await res.json(), points.length - 1);
  } catch { return null; }
}

/** The answer of OSRM's or Mapbox's route question. At most 1,500 points of line, so it stays small. */
export function readWay(j: unknown, legs: number): { line: [number, number][]; legs: number[] } | null {
  const x = j as { code?: string; routes?: { geometry?: { coordinates?: [number, number][] }; legs?: { duration?: number }[] }[] };
  const route = x?.code === "Ok" ? x.routes?.[0] : undefined; const c = route?.geometry?.coordinates; if (!route || !Array.isArray(c) || c.length < 2) return null;
  const d = (route.legs ?? []).map((l) => (typeof l.duration === "number" && Number.isFinite(l.duration) ? Math.round(l.duration) : NaN)); if (d.length !== legs || d.some(Number.isNaN)) return null;
  const step = Math.max(1, Math.ceil(c.length / 1500)); const line = c.filter((_, i) => i % step === 0 || i === c.length - 1).map(([lng, lat]) => [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6] as [number, number]);
  return { line, legs: d };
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
    const part = to.slice(i, Math.min(i + r.chunk, MAX_POINTS)); const at = [from, ...part].map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
    const q = new URLSearchParams({ sources: "0", annotations: "duration,distance", ...(r.token && { access_token: r.token }) });
    try {
      const res = await fetch(`${r.base}/${at}?${q}`, { signal: AbortSignal.timeout(5000), cache: "no-store" }); if (!res.ok) return null;
      const got = readMatrix(await res.json(), part.length); if (!got) return null; out.push(...got);
    } catch { return null; }
  }
  while (out.length < to.length) out.push(null);
  return out;
}
