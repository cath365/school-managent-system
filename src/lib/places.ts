import { readFileSync } from "node:fs";
import path from "node:path";
import { isPoint, metres, type Point } from "./bus";

/* Places by their name: "Mtendere East", "Helen Kaunda", a school, a clinic, a market. Zambia's are in the app itself (data/places-zm.tsv, made by
   scripts/places.mjs from OpenStreetMap), so they are found at once and always, also when written a little differently: the map says "Mutendere". What isn't
   there, and other countries, is asked of Photon (OpenStreetMap too, free, no key). Photon gets the words typed and about where to look, never who asks. */
export type PlaceKind = "area" | "town" | "village" | "school" | "clinic" | "market" | "bus" | "fuel" | "police" | "church" | "hotel" | "other";
export type Place = { name: string; kind: PlaceKind; area: string; lat: number; lng: number; m?: number };
const KINDS: Record<string, PlaceKind> = { a: "area", t: "town", v: "village", s: "school", h: "clinic", m: "market", b: "bus", f: "fuel", p: "police", c: "church", g: "hotel", o: "other" };
export const PLACE_MIN = 2; const MANY = 8; const ENOUGH = 4; // letters before it looks; places shown; found here, so nobody else is asked

const SHORT: Record<string, string> = { rd: "road", ave: "avenue", hosp: "hospital", sch: "school", sec: "secondary", saint: "st" };
export const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").map((y) => SHORT[y] ?? y).join(" ");
const STREET = /\b(road|street|avenue|drive|close|crescent|lane)$/; // streets aren't in the app's own list
type Row = Place & { words: string[]; also: string[][]; near: string[] }; // also: its other names, "UTH"
let list: Row[] | null = null;
/** Zambia's places, read once. */
export function zambia(): Row[] {
  if (list) return list; let text = ""; try { text = readFileSync(path.join(process.cwd(), "data", "places-zm.tsv"), "utf8"); } catch { /* the list isn't there: Photon answers */ }
  return (list = text.split("\n").flatMap((l) => { const [name, k, lat, lng, area = "", also = ""] = l.trimEnd().split("\t"); return lng ? [{ name, kind: KINDS[k] ?? "other", lat: Number(lat), lng: Number(lng), area: area.trim(), words: plain(name).split(" "), also: also ? also.split("; ").map((x) => plain(x).split(" ")) : [], near: plain(area).split(" ").filter(Boolean) }] : []; }));
}
/** About Zambia's shape: whether its own list is the one to look in. */
export const inZambia = (p: Point) => p.lat > -18.1 && p.lat < -8.1 && p.lng > 21.9 && p.lng < 33.8;

/** How many letters differ, at most `most`: one more, one less, one other, or two the wrong way round. */
export function differs(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1; let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const now = [i]; let least = i; for (let j = 1; j <= b.length; j++) { let v = Math.min(one[j] + 1, now[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1); now[j] = v; if (v < least) least = v; } if (least > most) return most + 1; two = one; one = now; }
  return one[b.length];
}
/** How well a typed word is this word: 1 the same, less for its beginning (still typing) or another spelling, 0 not at all. */
function fits(q: string, w: string): number {
  if (q === w) return 1; if (w.startsWith(q)) return q.length < 2 ? 0.5 : 0.9; if (q.length < 4 || q[0] !== w[0]) return 0; const most = q.length > 6 ? 2 : 1;
  const d = Math.min(differs(q, w, most), w.length > q.length ? differs(q, w.slice(0, q.length), 1) + 0.5 : 9); return d <= most ? 0.8 - d * 0.12 : 0;
}
const WEIGHT: Partial<Record<PlaceKind, number>> = { area: 0.5, town: 0.55, village: 0.1, school: 0.12, clinic: 0.12, market: 0.15, bus: -0.05, church: -0.05 };
/** The best places for the words typed. Every word must be in the name or the area; with one word nowhere to be found ("Mtendere East"), places with the others come last. */
export function rank<T extends Row>(rows: T[], typed: string, near: Point | null, many = MANY): T[] {
  const q = plain(typed).split(" ").filter(Boolean).slice(0, 6); if (!q.length || q.join("").length < PLACE_MIN) return []; const out: { x: T; score: number }[] = [];
  for (const x of rows) for (const words of [x.words, ...x.also]) {
    let sum = 0, lost = 0, own = 0; for (const w of q) { let best = 0; for (const y of words) { const f = fits(w, y); if (f > best) best = f; if (best === 1) break; } if (best) own++; else { for (const y of x.near) { const f = fits(w, y) * 0.6; if (f > best) best = f; } } if (!best && ++lost > (q.length > 1 ? 1 : 0)) break; sum += best; }
    if (!own || lost > (q.length > 1 ? 1 : 0)) continue; const m = near ? metres(near, x) : 0;
    const whole = own === q.length ? (words.length === q.length ? 0.45 : 0) - Math.min(0.3, (words.length - q.length) * 0.05) : 0; // the name and nothing more
    out.push({ x, score: sum / q.length + whole - lost * 0.45 + (WEIGHT[x.kind] ?? 0) - (near ? Math.min(1.2, Math.log2(1 + m / 4000) * 0.17) : 0) });
  }
  const seen = new Set<T>(); return out.sort((a, b) => b.score - a.score).filter(({ x }) => !seen.has(x) && seen.add(x)).slice(0, many).map(({ x }) => x);
}
const tidy = ({ name, kind, area, lat, lng }: Place, near: Point | null): Place => ({ name, kind, area, lat, lng, ...(near && { m: Math.round(metres(near, { lat, lng })) }) });

/* ---- Photon ---- */
type Feature = { geometry?: { coordinates?: number[] }; properties?: Record<string, string | undefined> };
export function kindOf(key = "", value = ""): PlaceKind {
  if (key === "place") return /city|town/.test(value) ? "town" : /village|hamlet|locality|farm/.test(value) ? "village" : "area"; if (/school|college|university|kindergarten/.test(value)) return "school"; if (/clinic|hospital|doctors/.test(value)) return "clinic"; if (key === "shop" || value === "marketplace") return "market";
  if (/bus_stop|bus_station/.test(value)) return "bus"; if (value === "fuel") return "fuel"; if (value === "police") return "police"; if (value === "place_of_worship") return "church"; return /hotel|guest_house/.test(value) ? "hotel" : "other";
}
export const readPhoton = (j: unknown): Place[] => ((j as { features?: Feature[] } | null)?.features ?? []).flatMap((f) => {
  const [lng, lat] = f.geometry?.coordinates ?? [], p = f.properties ?? {}; const name = p.name?.trim() || p.street?.trim(); if (!name || !isPoint(lat, lng)) return [];
  return [{ name: name.slice(0, 90), kind: kindOf(p.osm_key, p.osm_value), area: [p.district ?? p.locality, p.city ?? p.county, p.city ? "" : p.state].filter((x, i, l) => x && x !== name && l.indexOf(x) === i).join(", "), lat, lng }];
});
const kept = new Map<string, Place[]>(); // what Photon said, so the same letters aren't asked twice
async function photon(q: string, near: Point | null, home: boolean): Promise<Place[]> {
  const at = process.env.PLACES_URL?.trim() || "https://photon.komoot.io/api/"; if (at === "off") return [];
  const x = new URLSearchParams({ q, limit: String(MANY), lang: "en", ...(near && { lat: near.lat.toFixed(1), lon: near.lng.toFixed(1) }), ...(home && { countrycode: "ZM" }) }); const key = x.toString(); const was = kept.get(key); if (was) return was; // about 10 km sure, no more
  for (let i = 0; i < 2; i++) { // it is busy now and then
    try { const r = await fetch(`${at}?${x}`, { signal: AbortSignal.timeout(3500), cache: "no-store" }); if (r.ok) { const got = readPhoton(await r.json()); if (kept.size > 2000) kept.clear(); kept.set(key, got); return got; } if (r.status < 500 && r.status !== 429) return []; } catch { return []; }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return [];
}
/** Places by name, the best first. `mayAsk`: whether Photon may be asked when the app's own list has too few. */
export async function findPlaces(typed: string, near: Point | null, home: boolean, mayAsk: () => Promise<boolean> = async () => true): Promise<Place[]> {
  const q = typed.replace(/\s+/g, " ").trim().slice(0, 80); if (plain(q).length < PLACE_MIN) return []; const own = home ? rank(zambia(), q, near) : []; const words = plain(q).split(" ");
  const sure = own.filter((x) => words.every((w) => [...x.words, ...x.also.flat(), ...x.near].some((y) => fits(w, y) > 0))); let more: Place[] = [];
  const street = STREET.test(plain(q)); if ((sure.length < ENOUGH || street) && plain(q).length > 2 && (await mayAsk())) more = (await photon(q, near, home)).filter((x) => !near || home || metres(near, x) < 1_500_000);
  const out: Place[] = []; for (const x of street ? [...more, ...own] : [...sure, ...more, ...own]) if (!out.some((y) => plain(y.name) === plain(x.name) && metres(y, x) < 400)) out.push(tidy(x, near)); return out.slice(0, MANY);
}
/** What people would call this point: the nearest place with a name close by, or the area it is in. null where nothing is known. */
export function nameOf(p: Point): string | null {
  if (!inZambia(p)) return null; let near: Row | null = null, d = 250, area: Row | null = null, e = 2500;
  for (const x of zambia()) { if (Math.abs(x.lat - p.lat) > 0.03 || Math.abs(x.lng - p.lng) > 0.03) continue; const m = metres(p, x); if (/^(area|town|village)$/.test(x.kind)) { if (m < e) { e = m; area = x; } } else if (m < d) { d = m; near = x; } }
  return near && area ? `${near.name}, ${area.name}` : (near ?? area)?.name ?? null;
}
/** Where a town is, by its name: a school that isn't on the map yet still searches around its own town. */
export const townOf = (city: string | null): Point | null => { const q = plain(city ?? ""); const x = q ? zambia().find((y) => y.kind === "town" && plain(y.name) === q) : undefined; return x ? { lat: x.lat, lng: x.lng } : null; };
/** Whether Zambia's own list is the one for this school: it says so, or it is where places of the list are. */
export const atHome = (x: { country: string | null; currency: string }, near: Point | null) => /zambia/i.test(x.country ?? "") || x.currency === "ZMW" || (!!near && inZambia(near) && zambia().some((y) => Math.abs(y.lat - near.lat) < 0.09 && Math.abs(y.lng - near.lng) < 0.09));

/* ---- The names of the pick-up points ---- */
type Stop = { stop: string | null; lat: number | null; lng: number | null };
/** What a pick-up point is called: the words the school wrote, else the place it is near on the map. In the reader's words; "" when nothing is known. Never asked of anyone else. */
export function stopName(r: Stop, t: (x: string) => string): string {
  if (r.stop?.trim()) return r.stop.trim(); const x = r.lat !== null && r.lng !== null ? nameOf({ lat: r.lat, lng: r.lng }) : null; return x ? t("near {place}").replace("{place}", x) : "";
}
export type Guess = { name: string; area: string; lat: number; lng: number; m?: number; sure: boolean };
const FILL = new Set("near by the at opposite opp behind beside next to in of from around stop pickup pick up point".split(" ")), COMMON = new Set("market school hospital clinic church shop shops mall station road junction gate police main".split(" "));
/** Where a pick-up point that is only written ("Mtendere East") is on the map: where other children of the route with the same words wait, else the place with that
    name near the route. `sure`: only one such place. A person says yes before it counts: families are told by it when the bus is near. */
export function guessStops<T extends Stop & { id: string; routeId: string }>(riders: T[], near: Point | null, home: boolean): Map<string, Guess> {
  const out = new Map<string, Guess>(), known = new Map<string, Guess | null>();
  for (const r of riders) {
    const said = r.stop?.trim(); if (!said || r.lat !== null) continue; const words = plain(said).split(" ").filter((w) => w && !FILL.has(w)); if (!words.length) continue; const text = words.join(" ");
    const own = riders.filter((x) => x.routeId === r.routeId && x.lat !== null && x.lng !== null); const same = own.filter((x) => x.stop && plain(x.stop) === plain(said)) as (T & Point)[];
    if (same.length) { const p = same[0]; out.set(r.id, { name: said, area: nameOf(p) ?? "", lat: p.lat, lng: p.lng, ...(near && { m: Math.round(metres(near, p)) }), sure: same.every((x) => metres(p, x) < 300) }); continue; }
    if (!home) continue; const at = own.length ? { lat: own.reduce((n, x) => n + x.lat!, 0) / own.length, lng: own.reduce((n, x) => n + x.lng!, 0) / own.length } : near; const key = `${text}|${r.routeId}`;
    if (!known.has(key)) {
      const got = rank(zambia(), text, at).filter((x) => !at || metres(at, x) < 40_000); const whole = got.filter((x) => words.every((w) => [...x.words, ...x.also.flat()].some((y) => fits(w, y) > 0))); const x = whole[0] ?? (words.length > 2 ? got[0] : undefined); const exact = whole.filter((y) => plain(y.name) === text || y.also.some((z) => z.join(" ") === text));
      known.set(key, x ? { name: x.name, area: x.area, lat: x.lat, lng: x.lng, ...(near && { m: Math.round(metres(near, x)) }), sure: !!whole.length && !words.every((w) => COMMON.has(w)) && (exact.includes(x) ? exact.every((y) => metres(x, y) < 1500) : whole.length === 1) } : null);
    }
    const g = known.get(key); if (g) out.set(r.id, g);
  }
  return out;
}
