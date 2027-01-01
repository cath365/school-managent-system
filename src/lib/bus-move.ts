import { along, dirTo, far, milestones, moved, turnBy, type LL } from "./map3d";

/* How a bus moves on the maps, the flat one and the 3D one. A new place comes every second (the driver's own phone) or every ten (parents and the school);
   between two of them the bus drives along its road, round the corners, and its nose always points where it goes. It stands still when it stands, though a
   phone's place then jumps about. Pure rules, so they can be tested. */

export const ON_ROAD = 30; // metres: this close to a way, the bus is on it
export const TREMBLE = 30; // metres: a phone's place jumps about this much while the bus stands
const JUMP = 2500; // metres: further than this it isn't driven, only put there
const CURVE = 5; // metres before and after a corner in which the bus turns
const SLOWEST = 11_000, OWN_SLOWEST = 2500; // thousandths of a second for one drive, at most: from the school's server, or this phone itself

export type Way = { pts: LL[]; stones: number[] };
export const wayOf = (pts: LL[]): Way => ({ pts, stones: milestones(pts) });
/** What is known of a bus now. fix: when it was there, so that the same news twice isn't two; own: this phone is in it; still: it stands. dir: which way it drives, as far as known. */
export type Seen = { at: LL; dir?: number; still?: boolean; fix?: number; own?: boolean };
/** The same, from a bus's mark on a map. */
export const seenOf = ({ lat, lng, dir, still, fix, own }: { lat: number; lng: number } & Omit<Seen, "at">): Seen => ({ at: [lat, lng], dir, still, fix, own });
/** A bus on the map. It drives along `path`, from `t0` on for `ms`, over the first `long` metres of it. */
export type Car = { path: Way; long: number; nose: number; goal: LL; base: LL; fix?: number; still: boolean; on: Way | null; m: number; ways: Way[]; t0: number; ms: number; since: number; /** put there, not driven */ put: boolean };

/** Metres from the start of the way, metres beside it, and whether the bus drives against the way's direction. A way often comes back along the same road, or crosses itself: the direction the bus drives tells which part it is on, and `extra` what else speaks against a part. */
function seat(w: Way, p: LL, dir: number | undefined, extra: (m: number) => number = () => 0): { m: number; off: number; back: boolean } | null {
  let best: { m: number; off: number; back: boolean } | null = null, least = Infinity; const kx = 111_320 * Math.cos((p[0] * Math.PI) / 180), ky = 110_574;
  for (let i = 1; i < w.pts.length; i++) {
    const a = w.pts[i - 1], b = w.pts[i], ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, d = dx * dx + dy * dy; if (!d) continue;
    const k = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / d)), off = Math.hypot(ax + k * dx, ay + k * dy); if (off > ON_ROAD) continue;
    const turn = dir === undefined ? 0 : Math.abs(turnBy((Math.atan2(dx, dy) * 180) / Math.PI, dir)), back = turn > 90, m = w.stones[i - 1] + (w.stones[i] - w.stones[i - 1]) * k;
    const cost = off + (back ? 25 + (180 - turn) * 0.25 : turn * 0.25) + extra(m); if (cost < least - 0.01) { least = cost; best = { m, off, back }; }
  }
  return best;
}
const same = (a: Way, b: Way | null) => !!b && (a.pts === b.pts || (a.pts.length === b.pts.length && far(a.pts[0], b.pts[0]) < 1 && far(a.pts.at(-1)!, b.pts.at(-1)!) < 1));
/** The part of a way between two places on it, in the order it is driven. */
function part(w: Way, from: number, to: number): LL[] {
  const long = w.stones.at(-1) ?? 0, [a, b] = [from, to].map((m) => Math.min(long, Math.max(0, m))); const lo = Math.min(a, b), hi = Math.max(a, b);
  const out = [along(w.pts, lo, w.stones).at, ...w.pts.filter((_, i) => w.stones[i] > lo + 0.05 && w.stones[i] < hi - 0.05), along(w.pts, hi, w.stones).at]; return b < a ? out.reverse() : out;
}
/** Where no road is known: a bend that starts the way the bus looks and ends the way it drives there. */
function bend(a: LL, nose: number, b: LL, dir: number | undefined): LL[] {
  const d = far(a, b), way = dirTo(a, b); const h1 = Math.abs(turnBy(nose, way)) < 80 ? d * 0.35 : 0, h2 = dir !== undefined && Math.abs(turnBy(dir, way)) < 80 ? d * 0.35 : 0; if (!h1 && !h2) return [a, b];
  const p = moved(a, nose, h1), q = moved(b, dir ?? way, -h2); return Array.from({ length: 17 }, (_, i) => { const k = i / 16, n = 1 - k; const mix = (j: 0 | 1) => n * n * n * a[j] + 3 * n * n * k * p[j] + 3 * n * k * k * q[j] + k * k * k * b[j]; return [mix(0), mix(1)] as LL; });
}
/** Which way the path goes here, with corners rounded off. */
function heading(p: Way, m: number) { const first = along(p.pts, m - CURVE, p.stones).dir; let sum = 0; for (let i = 1; i <= 8; i++) sum += turnBy(first, along(p.pts, Math.max(0, m - CURVE + (i * CURVE) / 4), p.stones).dir); return (first + sum / 8 + 720) % 360; }

/** Where the bus is at this moment, and where its nose points. */
export function placeOf(c: Car, t: number): { at: LL; dir: number } {
  if (!c.long) return { at: c.goal, dir: c.nose }; const m = c.long * Math.min(1, Math.max(0, (t - c.t0) / c.ms)); return { at: along(c.path.pts, m, c.path.stones).at, dir: heading(c.path, m) };
}
export const driving = (c: Car, t: number) => c.long > 0 && t - c.t0 < c.ms;

/** News of a bus: what it does from now on. `ways`: the roads it may be on, the likeliest first. `t`: now, in thousandths of a second. */
export function drive(was: Car | null, x: Seen, ways: Way[], t: number): Car {
  if (!was || far(was.base, x.at) > JUMP) {
    const w = ways.find((y) => seat(y, x.at, x.dir)), s = w && seat(w, x.at, x.dir)!; const g = w && along(w.pts, s!.m, w.stones); const goal = g?.at ?? x.at;
    return { path: wayOf([goal, goal]), long: 0, nose: g ? (g.dir + (s!.back ? 180 : 0)) % 360 : (x.dir ?? 0), goal, base: x.at, fix: x.fix, still: !!x.still, on: w ?? null, m: s?.m ?? 0, ways, t0: t, ms: 1, since: t, put: true };
  }
  if (x.fix === undefined ? far(was.base, x.at) < 0.5 : x.fix === was.fix) return was.put ? { ...was, put: false } : was; // nothing new
  const next: Car = { ...was, fix: x.fix, still: !!x.still, ways: ways.length ? ways : was.ways, put: false }; const apart = far(was.base, x.at);
  if (x.still ? was.still && apart < TREMBLE : x.still === undefined && apart < 8) return next; // it stands: only its place trembles
  const here = placeOf(was, t), quiet = !!x.still && was.still, dir = quiet ? here.dir : x.dir, little = quiet ? 100 : TREMBLE; // standing it doesn't turn, however far its place jumps
  const ms = Math.min(x.own ? OWN_SLOWEST : SLOWEST, Math.max(700, (t - was.since) * 1.05)); const go = (pts: LL[], long: number, more: Partial<Car>): Car => ({ ...next, path: wayOf(pts), long, base: x.at, t0: t, ms, since: t, ...more });
  for (const w of [...ways, ...was.ways]) { // the old ways too: a new one often begins where the bus is now, and it is still on its way there
    const before = same(w, was.on) ? was.m : null; const b = seat(w, x.at, dir, (m) => (before === null || (m > before - TREMBLE && m < before + 1500) ? 0 : 20)); if (!b) continue;
    const end = along(w.pts, b.m, w.stones).at, straight = far(here.at, end); const a = seat(w, here.at, here.dir, (m) => Math.min(60, Math.max(0, Math.abs(b.m - m) - straight * 1.5) * 0.2)); if (!a) continue;
    const d = b.m - a.m, long = Math.abs(d), sign = d < 0 ? -1 : 1; if (long > straight * 2.5 + 60) continue;
    if (long < 1 || (long < little && (d < 0) !== b.back)) return next; // a little way against the direction it drives: the phone's place trembles
    const lead = a.off > 1 ? Math.min(long, Math.max(6, a.off * 1.5)) : 0; const pts = [...(lead ? [here.at] : []), ...part(w, a.m + sign * lead, b.m)]; const on = part(w, b.m, b.m + sign * CURVE), round = pts.length > 1 && Math.abs(turnBy(dirTo(pts.at(-2)!, pts.at(-1)!), dirTo(on[0], on.at(-1)!))) > 100, tail = round ? [] : on.slice(1); // the tail: how the road goes on, for the nose; not where the way turns back, or the bus would stop half turned
    return go([...pts, ...tail], milestones(pts).at(-1)!, { on: w, m: b.m, goal: end });
  }
  const w = ways.find((y) => seat(y, x.at, dir)), s = w && seat(w, x.at, dir)!, g = w && along(w.pts, s!.m, w.stones); const goal = g?.at ?? x.at; if (far(here.at, goal) < (quiet ? little : 3)) return next; // from beside the road back onto it, or no road at all
  const pts = bend(here.at, here.dir, goal, g ? (g.dir + (s!.back ? 180 : 0)) % 360 : dir); return go(pts, milestones(pts).at(-1)!, { on: w ?? null, m: s?.m ?? 0, goal });
}

/** Turns the nose a little further to where it should point, `dt` thousandths of a second after the last picture. */
export const steer = (nose: number, want: number, dt: number) => (nose + turnBy(nose, want) * (1 - Math.exp(-dt / 130)) + 360) % 360;

/** Which way this phone drives, from one place to the next. `from`: where that was last read. */
export type Track = { from: LL; dir: number | null; still: boolean | undefined };
/** The phone's own compass of movement when it really drives; else from where it was to where it is, once that is more than its place can be wrong. Standing, the direction stays. */
export function track(was: Track | null, p: { lat: number; lng: number; accuracy?: number | null; speed?: number | null; heading?: number | null }): Track {
  const at: LL = [p.lat, p.lng], sure = Math.min(40, Math.max(12, p.accuracy ?? 12)); const speed = typeof p.speed === "number" && p.speed >= 0 ? p.speed : null, still = speed === null ? undefined : speed < 0.8;
  if (speed !== null && speed > 1.5 && typeof p.heading === "number" && p.heading >= 0) return { from: at, dir: p.heading % 360, still }; // NaN and -1 mean: it doesn't know
  if (!was) return { from: at, dir: null, still }; const d = far(was.from, at); return d < (still ? Math.max(40, sure * 2) : sure) ? { ...was, still } : { from: at, dir: Math.round(dirTo(was.from, at)) % 360, still };
}
