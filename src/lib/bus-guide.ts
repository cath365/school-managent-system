import { metres, type Point } from "./bus";

/* The voice that guides the driver: where the bus is on the way it follows, what to say now, and why this way. Pure rules, so they can be tested; the
   phone speaks them on Drive the bus (components/bus-guide.tsx). The sentences for the turns come with the way, from the routing service. */

export type Turn = { at: number; type: string; side: string; road: string; text: string }; // at: metres from the start of the way
export type Guide = { long: number; turns: Turn[]; say: [at: number, text: string][] }; // say: speak this from so many metres on
export type Followed = { line: [number, number][]; legs: number[]; late?: number; via?: string; guide?: Guide; known?: number; usual?: number; own?: boolean }; // known: on how many of its last trips the bus took this road; own: the service didn't suggest it
export const OFF_WAY = 60; // metres from the way: the driver took another road
export const BETTER = 120; // seconds: another way must win this much before the driver is sent another way
const MISSED = 150; // metres: a sentence this far behind is not said any more

type Step = { distance?: number; name?: string; maneuver?: { type?: string; modifier?: string; instruction?: string }; voiceInstructions?: { distanceAlongGeometry?: number; announcement?: string }[] };
/** The turns and the sentences of one part of a way. undefined when the service gives no words. */
export function readGuide(steps: Step[] | undefined): Guide | undefined {
  if (!steps?.length) return; const turns: Turn[] = [], say: Guide["say"] = []; let at = 0;
  for (const s of steps) {
    const m = s.maneuver; if (m?.instruction && m.type !== "depart") turns.push({ at: Math.round(at), type: m.type ?? "", side: m.modifier ?? "", road: s.name ?? "", text: m.instruction });
    at += s.distance ?? 0; for (const v of s.voiceInstructions ?? []) if (v.announcement) say.push([Math.max(0, Math.round(at - (v.distanceAlongGeometry ?? 0))), v.announcement]); // the service counts back from the turn
  }
  return turns.length ? { long: Math.round(at), turns, say: say.sort((a, b) => a[0] - b[0]) } : undefined;
}

/** Where the bus is on a line: metres from its start, and metres beside it. Looks near where it was before, so a way that crosses itself doesn't jump. */
export function onLine(line: [number, number][], p: Point, before = 0): { at: number; off: number } {
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180), ky = 110_574; let best = { at: 0, off: Infinity }, near = { at: 0, off: Infinity }, long = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = (line[i][1] - p.lng) * kx, ay = (line[i][0] - p.lat) * ky, bx = (line[i + 1][1] - p.lng) * kx, by = (line[i + 1][0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy); const k = d ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (d * d))) : 0; const off = Math.hypot(ax + k * dx, ay + k * dy), at = long + k * d;
    if (off < best.off) best = { at, off }; if (at >= before - 80 && at <= before + 1200 && off < near.off) near = { at, off }; long += d;
  }
  return near.off <= OFF_WAY ? near : best;
}
const longOf = (line: [number, number][]) => line.slice(1).reduce((n, [lat, lng], i) => n + metres({ lat: line[i][0], lng: line[i][1] }, { lat, lng }), 0);

/** What the driver needs now: the next turn and how far it is, the sentence to say (its number, so it is said once), and whether the bus left the way. */
export function guideNow(way: Followed, p: Point, before: number, said: number): { at: number; off: boolean; turn: Turn | null; to: number; say: number; text: string | null } {
  const { at, off } = onLine(way.line, p, before); const g = way.guide; if (!g) return { at, off: off > OFF_WAY, turn: null, to: 0, say: said, text: null };
  const here = at * (g.long / (longOf(way.line) || 1)); // the service measures the road, the line is a little shorter
  const turn = g.turns.find((t) => t.at > here + 5) ?? g.turns.at(-1)!; let k = said; g.say.forEach(([from], i) => { if (from <= here + 10) k = Math.max(k, i); });
  return { at, off: off > OFF_WAY, turn, to: Math.max(0, Math.round(turn.at - here)), say: k, text: off <= OFF_WAY && k > said && here - g.say[k][0] < MISSED ? g.say[k][1] : null };
}

/** How much of way `a` runs along way `b`: 1 is all of it. */
export function sameWay(a: [number, number][], b: [number, number][]) {
  const pts = a.filter((_, i) => i % Math.max(1, Math.floor(a.length / 40)) === 0); return pts.filter(([lat, lng]) => onLine(b, { lat, lng }).off < 40).length / pts.length;
}
/** New ways came in while one is followed: which to follow now. The same one, unless another is clearly faster or the driver chose it by hand. */
export function keepWay(old: Followed | null, ways: Followed[], byHand: boolean): { pick: number; changed: boolean } {
  if (!old || !ways.length) return { pick: 0, changed: false };
  let k = -1, best = 0.75; ways.forEach((w, i) => { const s = sameWay(w.line, old.line); if (s > best) { best = s; k = i; } });
  if (k < 0) return { pick: 0, changed: true }; if (byHand || k === 0 || ways[k].legs[0] - ways[0].legs[0] < BETTER) return { pick: k, changed: false };
  return { pick: 0, changed: true };
}
/** Why this way: against the fastest of the others, and what the traffic adds. In the reader's words. */
export function whyThis(ways: Followed[], pick: number, w: Record<string, string>): string {
  const way = ways[pick]; if (!way) return ""; const other = ways.filter((_, i) => i !== pick).sort((a, b) => a.legs[0] - b.legs[0])[0]; const min = (s: number) => String(Math.round(s / 60));
  const take = way.via ? w.takeRoad.replace("{road}", way.via) : w.takeThis; const out = [take];
  if (other) { const d = other.legs[0] - way.legs[0]; const b = other.via && other.via !== way.via ? other.via : w.theOther;
    out.push((d >= 60 ? w.faster : d <= -60 ? w.slower : w.sameTime).replace("{n}", min(Math.abs(d))).replace("{other}", b)); if (d >= 60 && (other.late ?? 0) >= 60) out.push(w.otherSlow.replace("{other}", b).replace("{n}", min(other.late!))); }
  if (way.known && way.usual) out.push(w.yourBus.replace("{k}", String(way.known)).replace("{n}", String(Math.max(1, Math.round(way.usual / 60)))));
  if ((way.late ?? 0) >= 60) out.push(w.addsTime.replace("{n}", min(way.late!)));
  return out.join(" ").replace(/\b1 minutes\b/g, "1 minute"); // the same in English and French
}
/** A distance the way people say it. */
export const nice = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / (m < 200 ? 10 : 50)) * (m < 200 ? 10 : 50))} m` : `${(m / 1000).toFixed(1)} km`);
