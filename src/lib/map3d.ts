import type { StyleSpecification } from "maplibre-gl";

/* How the 3D bus map looks, and where things stand on it: dark roads with lane lines as wide as real roads, green land, houses, the way in blue. The
   street map is OpenFreeMap's (OpenStreetMap, free, no key). It knows what kind of road each one is, whether it is one way, tarred or a bridge, but not
   how many lanes it has: the lane lines are drawn for the kind of road. Pure rules, so they can be tested; the drawing is components/bus-map-3d.tsx. */

export type LL = [lat: number, lng: number];
const EARTH = 40_075_016.686; const rad = (d: number) => (d * Math.PI) / 180;
/** Pixels a metre takes on the map at this zoom. */
export const pxPerMetre = (zoom: number, lat: number) => (512 * 2 ** zoom) / (EARTH * Math.cos(rad(lat)));

/* ---- Along a way ---- */
const flat = (at: LL) => { const kx = 111_320 * Math.cos(rad(at[0])), ky = 110_574; return { x: (p: LL) => (p[1] - at[1]) * kx, y: (p: LL) => (p[0] - at[0]) * ky, back: (x: number, y: number): LL => [at[0] + y / ky, at[1] + x / kx] }; };
export const far = (a: LL, b: LL) => { const f = flat(a); return Math.hypot(f.x(b), f.y(b)); };
/** Which way b lies from a: 0 north, 90 east. */
export const dirTo = (a: LL, b: LL) => { const f = flat(a); return ((Math.atan2(f.x(b), f.y(b)) * 180) / Math.PI + 360) % 360; };
/** Metres from the start of the line to each of its points. */
export const milestones = (line: LL[]) => { const out = [0]; for (let i = 1; i < line.length; i++) out.push(out[i - 1] + far(line[i - 1], line[i])); return out; };
/** The place so many metres along the line, and which way the line goes there. */
export function along(line: LL[], m: number, stones = milestones(line)): { at: LL; dir: number } {
  const n = line.length; if (n < 2) return { at: line[0] ?? [0, 0], dir: 0 };
  let i = 1; while (i < n - 1 && stones[i] < m) i++; const a = line[i - 1], b = line[i], d = stones[i] - stones[i - 1]; const k = d ? Math.min(1, Math.max(0, (m - stones[i - 1]) / d)) : 0;
  return { at: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], dir: dirTo(a, b) };
}
/** The nearest place of the line to a point: metres along the line, and metres beside it. `from`: don't look further back than this. */
export function nearest(line: LL[], p: LL, from = 0, stones = milestones(line)): { m: number; off: number } {
  let best = { m: 0, off: Infinity }; const f = flat(p);
  for (let i = 1; i < line.length; i++) {
    if (stones[i] < from) continue; const ax = f.x(line[i - 1]), ay = f.y(line[i - 1]), dx = f.x(line[i]) - ax, dy = f.y(line[i]) - ay, d = dx * dx + dy * dy;
    const k = d ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / d)) : 0; const off = Math.hypot(ax + k * dx, ay + k * dy); if (off < best.off) best = { m: stones[i - 1] + (stones[i] - stones[i - 1]) * k, off };
  }
  return best;
}
/** The place so many metres ahead of here (and to the right), looking this way. */
export const moved = (at: LL, dir: number, ahead: number, right = 0): LL => { const f = flat(at), a = rad(dir); return f.back(Math.sin(a) * ahead + Math.cos(a) * right, Math.cos(a) * ahead - Math.sin(a) * right); };
/** The place for the label of another way: where it has just left this one, or (`half`) halfway along the part that is its own. */
export function fork(other: LL[], main: LL[], half = false): LL {
  const a = milestones(other), b = milestones(main), long = a.at(-1)!; const same = (m: number) => nearest(main, along(other, m, a).at, 0, b).off < 30; let m = 0; while (m < long && same(m)) m += 25; if (m >= long) return along(other, long / 2, a).at;
  let end = m; if (half) while (end < long && !same(end)) end += 25; return along(other, half ? (m + Math.min(end, long)) / 2 : Math.min(long, m + 45), a).at;
}
/** How far to turn from one direction to another, the short way round. */
export const turnBy = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/* ---- The next turn, and what is left of the way (lib/bus-guide.ts gives the turns) ---- */
type Guided = { line: LL[]; legs: number[]; guide?: { long: number } };
/** Metres and seconds to the end of the way, from where the next turn is on it (`at`) and how far it still is (`to`). */
export const left = (way: Guided, at: number, to: number) => { const long = way.guide?.long ?? 0, m = Math.max(0, long - at + to); return { m: Math.round(m), s: long ? Math.round((way.legs[0] * m) / long) : 0 }; };
/** The place of a turn on the map: the service measures the road, the line is a little shorter. */
export const turnAt = (way: Guided, at: number): LL => { const st = milestones(way.line), long = way.guide?.long; return along(way.line, long ? (at * st.at(-1)!) / long : at, st).at; };

/* ---- Flyovers: the road climbs to the bridge, goes level over it, and comes down again ---- */
export type Deck = { line: LL[]; stones: number[]; len: number; w: number; from: number; to: number; top: number; box: number[] }; // metres along the line: the bridge itself is between `from` and `to`
export const RAMP_LONG = 50; // metres of road before and after a bridge that climb to it
/** Metres: a short bridge over a stream lies level with the road, a long one stands high enough to drive under. */
export const bridgeTop = (long: number) => (long < 16 ? 0 : Math.min(5.8, (long - 8) * 0.085));
/** How high the road stands, so many metres along the line. */
export const bridgeHeight = (d: Pick<Deck, "len" | "from" | "to" | "top">, m: number) => { const inside = Math.min(40, (d.to - d.from) * 0.42); const up = d.from >= 12 ? d.from : d.from + inside, down = d.len - d.to >= 12 ? d.len - d.to : d.len - d.to + inside; const k = Math.min(1, Math.max(0, Math.min(m / up, (d.len - m) / down))); return d.top * k * k * (3 - 2 * k); };
type Road = { line: LL[]; bridge: boolean; w: number }; const spot = ([lat, lng]: LL) => Math.round(lat * 1e5) * 1e8 + Math.round(lng * 1e5);
/** The flyovers among the roads, each once and with the road that climbs to it: the street map may give a bridge twice, or in two parts where two of its squares meet. */
export function decks(roads: Road[]): Deck[] {
  const spans: { line: LL[]; w: number; stones: number[] }[] = []; const span = (line: LL[], w: number) => ({ line, w, stones: milestones(line) }); const near = (p: LL, x: { line: LL[]; stones: number[] }) => { const n = nearest(x.line, p, 0, x.stones); return n.off < 4 ? n.m : null; };
  for (const d of roads.filter((r) => r.bridge).map((r) => span(r.line, r.w)).sort((a, b) => b.stones.at(-1)! - a.stones.at(-1)!)) {
    const [p, q] = [d.line[0], d.line.at(-1)!]; let known = d.stones.at(-1)! < 3;
    for (let k = 0; k < spans.length && !known; k++) { const o = spans[k], a = near(p, o), b = near(q, o), oq = o.line.at(-1)!, op = o.line[0]; if (a !== null && b !== null) known = true;
      else if (a !== null && near(oq, d) !== null && far(oq, q) > 3 && far(oq, p) > 3) { const m = near(oq, d)!; spans[k] = span([...o.line, ...d.line.filter((_, i) => d.stones[i] > m + 0.5)], o.w); known = true; }
      else if (b !== null && near(op, d) !== null && far(op, p) > 3 && far(op, q) > 3) { const m = near(op, d)!; spans[k] = span([...d.line.filter((_, i) => d.stones[i] < m - 0.5), ...o.line], o.w); known = true; } }
    if (!known) spans.push(d);
  }
  // the roads that meet a bridge at one of its ends, and where roads begin or end: a side street joins there, also in the middle of a straight road
  const ends = new Set(spans.flatMap((s) => [spot(s.line[0]), spot(s.line.at(-1)!)])); const meet = new Map<number, LL[][]>(); const tips: LL[] = [];
  for (const r of roads) if (!r.bridge) for (const last of [false, true]) { const p = last ? r.line.at(-1)! : r.line[0], k = spot(p); tips.push(p); if (ends.has(k)) meet.set(k, [...(meet.get(k) ?? []), last ? [...r.line].reverse() : r.line]); }
  /** The road that goes on from here in this direction, as far as the climb may be: up to the next junction at most. */
  const climb = (at: LL, dir: number): LL[] => {
    const next = (meet.get(spot(at)) ?? []).map((line) => ({ line, turn: Math.abs(turnBy(dir, dirTo(line[0], line[1]))) })).filter((x) => x.turn < 30).sort((a, b) => a.turn - b.turn)[0]?.line; if (!next) return [];
    const st = milestones(next); let end = Math.min(RAMP_LONG, st.at(-1)!); for (const p of tips) if (Math.abs(p[0] - at[0]) < 6e-4 && Math.abs(p[1] - at[1]) < 6e-4) { const n = nearest(next, p, 0, st); if (n.off < 2.5 && n.m > 3 && n.m < end) end = n.m; }
    return [...next.filter((_, i) => i > 0 && st[i] < end - 0.5), along(next, end, st).at];
  };
  return spans.map(({ line, w, stones }) => { const long = stones.at(-1)!, top = bridgeTop(long); const [a0, a1] = line, [b1, b0] = line.slice(-2);
    const before = top ? climb(a0, dirTo(a1, a0)).reverse() : [], after = top ? climb(b0, dirTo(b1, b0)) : []; const all = [...before, ...line, ...after], st = milestones(all); const from = st[before.length], lat = all.map((p) => p[0]), lng = all.map((p) => p[1]), edge = 1e-4;
    return { line: all, stones: st, len: st.at(-1)!, w, from, to: from + long, top, box: [Math.min(...lat) - edge, Math.min(...lng) - edge, Math.max(...lat) + edge, Math.max(...lng) + edge] }; });
}
/** The place of a point on a line when it goes the same way (or straight back) and is right on it, else null: tells a bus on a bridge from one under it. */
export const onLine = (line: LL[], stones: number[], p: LL, dir: number, off = 4.5): number | null => { const n = nearest(line, p, 0, stones); if (n.off > off) return null; const d = Math.abs(turnBy(along(line, n.m, stones).dir, dir)); return d < 32 || d > 148 ? n.m : null; };

/* ---- The style ---- */
type Ex = unknown[]; type Lay = Record<string, unknown>;
export const LOOK = {
  grass: "#dcefc6", town: "#f1ede6", works: "#efebe9", field: "#e3efc9", wood: "#b9e092", park: "#bce68f", sand: "#f1e8cf", water: "#9fd3f0",
  verge: "#b5e27f", kerb: "#fbfbf7", tar: "#5b5e66", tarMain: "#4c4f56", yard: "#a3a7ad", gravel: "#d8c6a3", gravelEdge: "#c9b48c", mark: "#ffffff", edge: "#f6d365", path: "#efe9da",
  way: "#2f86ff", wayEdge: "#1a5be0", glow: "#4fa8ff", other: "#9aa6b8", went: "#8fb4a0", jam1: "#f79009", jam2: "#e5342b", jam3: "#8f1414",
  house: ["#e2e8f5", "#dbe2f2", "#ebe6e6", "#d3dcef", "#e9edf6"], wall: "#f7f7f5", mist: "#e9f1f7", label: "#1d2433",
};
const cls: Ex = ["get", "class"]; const is = (...x: string[]): Ex => ["in", cls, ["literal", x]]; const some = (k: string, d: unknown): Ex => ["coalesce", ["get", k], d];
const SIDE = ["minor", "busway", "raceway"], MID = ["tertiary", "secondary"], MAIN = ["primary", "trunk", "motorway"]; const YARDS = ["parking_aisle", "driveway", "drive-through", "alley"]; // the lanes of a car park
/** Metres from kerb to kerb, by the kind of road: 1 is one side of a double road, 2 is both ways on one road. */
export const ROAD_WIDTH = { yard: 3, service: 4.2, minor: 6.2, mid2: 9, mid1: 7.4, ramp: 5.8, main2: 11, main1: 8.8 };
export type RoadKind = keyof typeof ROAD_WIDTH; type Props = { class?: string; oneway?: number; ramp?: number; service?: string };
export const roadKind = (p: Props): RoadKind => { const c = p.class ?? ""; if (c === "service") return YARDS.includes(p.service ?? "") ? "yard" : "service"; const big = MAIN.includes(c); if (!big && !MID.includes(c)) return "minor"; if (p.ramp) return "ramp"; return `${big ? "main" : "mid"}${p.oneway ? 1 : 2}`; };
export const roadWidth = (p: Props) => ROAD_WIDTH[roadKind(p)];
/** The same rule for the map. Each kind has its own layers: a width that depends on the road itself is only right at whole zooms, and roads would come out too thin. */
const RAMP: Ex = ["==", some("ramp", 0), 1], ONE: Ex = ["!=", some("oneway", 0), 0], YARD: Ex = ["in", some("service", ""), ["literal", YARDS]];
const KINDS: Record<RoadKind, Ex> = { yard: ["all", is("service"), YARD], service: ["all", is("service"), ["!", YARD]], minor: is(...SIDE), mid2: ["all", is(...MID), ["!", RAMP], ["!", ONE]], mid1: ["all", is(...MID), ["!", RAMP], ONE], ramp: ["all", is(...MID, ...MAIN), RAMP], main2: ["all", is(...MAIN), ["!", RAMP], ["!", ONE]], main1: ["all", is(...MAIN), ["!", RAMP], ONE] };
const LEAST: Record<RoadKind, number> = { yard: 0.3, service: 0.5, minor: 0.7, mid2: 1.4, mid1: 1.2, ramp: 1, main2: 2.2, main1: 1.8 }; // pixels, seen from far away

const LINE: Ex = ["==", ["geometry-type"], "LineString"]; const GROUND: Ex = ["!", ["in", some("brunnel", ""), ["literal", ["tunnel", "bridge"]]]]; const BRIDGE: Ex = ["==", ["get", "brunnel"], "bridge"];
const TARRED: Ex = ["!=", some("surface", ""), "unpaved"];

/** Metres: how wide the way is drawn. */
export const WAY = 4.8;
/** Nearer than this zoom, bridges are drawn raised. */
export const FLAT = 14.6;
/** The whole style, for a map at this latitude. The names of the streets are added by the map once their white labels are drawn (see `labels`). */
export function style3d(lat: number, tiles = "https://tiles.openfreemap.org/planet"): StyleSpecification {
  /** Metres on the ground, as pixels at each zoom; from far away never less than so many pixels. */
  const size = (m: number, least = 0): Ex => ["interpolate", ["exponential", 2], ["zoom"], ...[10, 13, 15, 22].flatMap((z) => [z, z > 15 ? m * pxPerMetre(z, lat) : Math.max(m * pxPerMetre(z, lat), least)])];
  const shift = (m: number): Ex => ["interpolate", ["exponential", 2], ["zoom"], ...[13, 22].flatMap((z) => [z, m * pxPerMetre(z, lat)])];
  const omt = (id: string, layer: string, type: string, rest: Lay): Lay => ({ id, type, source: "omt", "source-layer": layer, ...rest });
  const road = (id: string, filter: Ex[], width: Ex, color: unknown, more: Lay = {}): Lay => omt(id, "transportation", "line", { filter: ["all", LINE, ...filter], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": width }, ...more });
  const land = (id: string, layer: string, filter: Ex, color: string): Lay => omt(id, layer, "fill", { filter, paint: { "fill-color": color, "fill-antialias": false } });
  const all = Object.keys(ROAD_WIDTH) as RoadKind[]; const small = (k: RoadKind): Lay => (k === "yard" || k === "service" ? { minzoom: 13.5 } : {}); const flat = { layout: { "line-cap": "butt", "line-join": "round" }, minzoom: 15 };
  const kerbs = all.filter((k) => k !== "yard").map((k) => road(`kerb-${k}`, [GROUND, KINDS[k]], size(ROAD_WIDTH[k] + (k === "service" ? 0.7 : k === "minor" ? 0.9 : 1.5), LEAST[k] + 1), ["case", TARRED, LOOK.kerb, LOOK.gravelEdge], small(k)));
  const tars = all.flatMap((k) => { const w = ROAD_WIDTH[k]; const big = /mid|main/.test(k), on = [GROUND, TARRED, KINDS[k]];
    return [road(`tar-${k}`, [GROUND, KINDS[k]], size(w, LEAST[k]), ["case", ["!", TARRED], LOOK.gravel, k === "yard" ? LOOK.yard : /main|ramp/.test(k) ? LOOK.tarMain : LOOK.tar], small(k)),
      ...(big ? [-1, 1].map((s) => road(`edge-${k}${s}`, on, size(0.2), LOOK.edge, { ...flat, paint: { "line-color": LOOK.edge, "line-width": size(0.2), "line-offset": shift(s * (w / 2 - 0.45)) } })) : []), // yellow along the edges
      ...(big || k === "minor" ? [road(`dash-${k}`, on, size(0.22), LOOK.mark, { ...flat, paint: { "line-color": LOOK.mark, "line-width": size(0.22), "line-dasharray": [15, 20] } })] : [])]; }); // white dashes down the middle
  const layers: Lay[] = [
    { id: "ground", type: "background", paint: { "background-color": LOOK.grass } },
    land("town", "landuse", is("residential", "suburb", "neighbourhood", "quarter", "school", "university", "college", "hospital", "kindergarten"), LOOK.town),
    land("works", "landuse", is("commercial", "retail", "industrial", "garages", "railway", "bus_station", "military"), LOOK.works),
    land("field", "landcover", is("farmland"), LOOK.field), land("grass", "landcover", is("grass"), LOOK.park), land("wood", "landcover", is("wood"), LOOK.wood), land("sand", "landcover", is("sand", "rock"), LOOK.sand),
    land("park", "park", ["!=", cls, "aboriginal_lands"], LOOK.park), land("play", "landuse", is("pitch", "playground", "stadium", "cemetery", "golf_course", "track"), LOOK.park),
    omt("water", "water", "fill", { filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "fill-color": LOOK.water } }),
    omt("stream", "waterway", "line", { filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "line-color": LOOK.water, "line-width": size(3, 0.8) } }),
    road("path", [GROUND, is("path", "pedestrian", "track")], size(1.8), LOOK.path, { minzoom: 14.5 }),
    road("verge-mid", [GROUND, is(...MID)], size(20), LOOK.verge, { minzoom: 14 }), road("verge-main", [GROUND, is(...MAIN)], size(27), LOOK.verge, { minzoom: 14 }), ...kerbs, ...tars,
    omt("rail", "transportation", "line", { filter: ["all", LINE, is("rail")], minzoom: 13, paint: { "line-color": "#8d8f96", "line-width": size(2.4, 0.8), "line-dasharray": [0.35, 0.35] } }),
    // bridges from far away; near by they stand up as flyovers (components/bus-3d-scene.ts)
    road("bridge-wall", [BRIDGE, is("service", ...SIDE, ...MID, ...MAIN)], size(10, 2), LOOK.wall, { ...flat, minzoom: 11, maxzoom: FLAT }), road("bridge", [BRIDGE, is("service", ...SIDE, ...MID, ...MAIN)], size(8, 1), LOOK.tarMain, { ...flat, minzoom: 11, maxzoom: FLAT }),
    // the way: where the bus went, other ways, the way itself with its lane lines showing through, slow traffic on it
    ...([["went", "trail", LOOK.went, LOOK.went, 3.4], ["other", "other", LOOK.other, "#77849a", 4.2], ["way", "road", LOOK.way, LOOK.wayEdge, WAY], ["jam1", "jam1", LOOK.jam1, LOOK.jam1, WAY - 0.4], ["jam2", "jam2", LOOK.jam2, LOOK.jam2, WAY - 0.4], ["jam3", "jam3", LOOK.jam3, LOOK.jam3, WAY - 0.4]] as const).flatMap(([id, kind, color, edge, w]) => [
      ...(id === "way" ? [{ id: "way-glow", type: "line", source: "way", minzoom: 15, filter: ["==", ["get", "kind"], kind], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": LOOK.glow, "line-width": size(WAY + 8), "line-blur": size(6), "line-opacity": 0.5 } }] : []),
      ...(id === "way" || id === "other" ? [{ id: `${id}-edge`, type: "line", source: "way", filter: ["==", ["get", "kind"], kind], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": edge, "line-width": size(w + 0.9, id === "way" ? 9 : 7) } }] : []),
      { id, type: "line", source: "way", filter: ["==", ["get", "kind"], kind], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": size(w, id === "went" ? 4 : id === "other" ? 5 : 6.5), "line-opacity": id === "went" ? 0.55 : id === "way" ? 0.88 : 0.95 } }]),
    { id: "way-lane", type: "line", source: "way", minzoom: 15, filter: ["==", ["get", "kind"], "road"], layout: { "line-cap": "butt", "line-join": "round" }, paint: { "line-color": "#d5e4ff", "line-width": size(0.24), "line-dasharray": [14, 18], "line-opacity": 0.75 } },
    { id: "guess", type: "line", source: "way", filter: ["==", ["get", "kind"], "plan"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": LOOK.way, "line-width": size(2.6, 5), "line-dasharray": [0.1, 2] } },
    omt("house", "building", "fill-extrusion", { minzoom: 14, filter: ["!", ["has", "hide_3d"]], paint: { "fill-extrusion-color": ["match", ["%", ["coalesce", ["id"], 0], 5], 0, LOOK.house[0], 1, LOOK.house[1], 2, LOOK.house[2], 3, LOOK.house[3], LOOK.house[4]],
      "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["coalesce", ["get", "render_height"], 4]], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.96, "fill-extrusion-vertical-gradient": true } }),
    { id: "way-behind", type: "line", source: "way", minzoom: 15, filter: ["==", ["get", "kind"], "road"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": LOOK.way, "line-width": size(WAY), "line-opacity": 0.22 } }, // seen a little through the houses in front of it
  ];
  return { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", light: { anchor: "map", position: [1.3, 210, 40], color: "#ffffff", intensity: 0.13 },
    sources: { omt: { type: "vector", url: tiles }, way: { type: "geojson", maxzoom: 14, data: { type: "FeatureCollection", features: [] } } }, layers } as unknown as StyleSpecification;
}

/** The places with a name of their own on the map, by the street map's word for them: the colour of their dot and name, and which goes first where there is no room for all. */
export const POI: Record<string, { color: string; first: number; of: string[] }> = {
  clinic: { color: "#c0362c", first: 1, of: ["hospital"] }, school: { color: "#5b3cc4", first: 2, of: ["school", "college"] }, shop: { color: "#a15c07", first: 3, of: ["shop", "grocery", "clothing_store"] }, fuel: { color: "#1d4fc4", first: 3, of: ["fuel"] },
  bus: { color: "#1a7245", first: 4, of: ["bus", "railway"] }, office: { color: "#344054", first: 4, of: ["police", "bank", "town_hall", "post", "library", "lodging", "stadium", "attraction", "museum"] }, church: { color: "#667085", first: 5, of: ["place_of_worship"] },
};
/** The names on the map: places (schools, clinics, markets, bus stops), streets on white labels with their numbers, and the areas, all standing upright. The pictures ("pill", "shield", "dot-...") are drawn by the map. */
export const labels = (lang = "en") => {
  const name: Ex = ["coalesce", ["get", `name:${lang}`], ["get", "name:latin"], ["get", "name"]]; const up = { "symbol-placement": "line", "text-rotation-alignment": "viewport", "text-pitch-alignment": "viewport", "icon-rotation-alignment": "viewport", "icon-pitch-alignment": "viewport", "text-font": ["Noto Sans Bold"] };
  const kinds = Object.entries(POI); const by = (f: (k: string) => unknown, rest: unknown): Ex => ["match", cls, ...kinds.flatMap(([k, v]) => [v.of, f(k)]), rest];
  return [
    { id: "poi", type: "symbol", source: "omt", "source-layer": "poi", minzoom: 14.5, filter: ["all", ["has", "name"], is(...kinds.flatMap(([, v]) => v.of)), ["<=", some("rank", 1), ["step", ["zoom"], 3, 15.5, 8, 16.5, 60]]],
      layout: { "symbol-sort-key": ["+", ["*", by((k) => POI[k].first, 9), 100], some("rank", 50)], "icon-image": by((k) => `dot-${k}`, "dot-office"), "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.75, 18, 1], "text-field": name, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 18, 13], "text-max-width": 9, "text-variable-anchor": ["left", "right", "top"], "text-radial-offset": 0.95, "text-justify": "auto", "text-optional": false, "text-padding": 10, "icon-padding": 6 },
      paint: { "text-color": by((k) => POI[k].color, "#344054"), "text-halo-color": "#ffffff", "text-halo-width": 1.8 } },
    { id: "ref", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 12, filter: ["all", ["has", "ref"], ["<=", ["get", "ref_length"], 5], is(...MAIN, "secondary")],
      layout: { ...up, "symbol-spacing": 480, "text-field": ["get", "ref"], "text-size": 12.5, "icon-image": "shield", "icon-text-fit": "both", "icon-text-fit-padding": [2, 5, 2, 5], "text-padding": 24 }, paint: { "text-color": "#ffffff" } },
    { id: "street", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 14, filter: ["all", ["has", "name"], is(...MAIN, ...MID, "minor")],
      layout: { ...up, "symbol-spacing": 1100, "symbol-sort-key": ["match", cls, "motorway", 0, "trunk", 1, "primary", 2, "secondary", 3, "tertiary", 4, 6], "text-field": name, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11.5, 18, 14], "text-max-width": 30, "text-anchor": "bottom", "text-offset": [0, -0.95], "icon-image": "pill", "icon-text-fit": "both", "icon-text-fit-padding": [3, 8, 3, 8], "text-padding": 14, "icon-padding": 10 }, paint: { "text-color": LOOK.label } },
    { id: "area", type: "symbol", source: "omt", "source-layer": "place", minzoom: 5, filter: ["all", ["has", "name"], is("city", "town", "suburb", "quarter", "neighbourhood", "village", "hamlet"), ["any", is("city", "town"), [">=", ["zoom"], 11]]],
      layout: { "symbol-sort-key": ["match", cls, "city", 0, "town", 1, "suburb", 2, "village", 3, 4], "text-field": name, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 13, 14, 17, ["match", cls, ["city", "town"], 21, 18]], "text-max-width": 8, "text-letter-spacing": 0.03, "text-padding": 16 }, paint: { "text-color": "#22406e", "text-halo-color": "#ffffff", "text-halo-width": 2.4 } },
  ];
};
