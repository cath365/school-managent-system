import type { CustomLayerInterface, Map as GlMap } from "maplibre-gl";
import { FLAT, LOOK, WAY, along, bridgeHeight, decks, milestones, nearest, onLine, pxPerMetre, roadWidth, type Deck, type LL } from "@/lib/map3d";

/* What stands on the 3D bus map: flyovers, trees, the bus (or the driver's arrow), and the mist at the horizon. Drawn with WebGL in one layer of MapLibre,
   sharing its depth, so a tree behind a house is hidden. Everything is measured in metres from one place (east, north, up). No library and no pictures to
   download. The trees are for the look: they stand on green land and beside the roads, never on a road or a house, but they are not the real trees. */

type V3 = [number, number, number]; const EARTH = 40_075_016.686; const rad = (d: number) => (d * Math.PI) / 180;
const hex = (x: string): V3 => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255) as V3;
const mercX = (lng: number) => (lng + 180) / 360, mercY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
/** Metres east and north of a place. */
const from = (home: LL) => { const k = EARTH * Math.cos(rad(home[0])), ox = mercX(home[1]), oy = mercY(home[0]); return (lat: number, lng: number): [number, number] => [(mercX(lng) - ox) * k, (oy - mercY(lat)) * k]; };

/* ---- Shapes: corners, which way each side faces, and its colour ---- */
class Shape {
  v: number[] = []; i: number[] = [];
  point(p: V3, n: V3, c: V3) { this.v.push(...p, ...n, ...c); return this.v.length / 9 - 1; }
  face(ps: V3[], c: V3) { // flat, seen from the side its corners go round anticlockwise
    const [a, b, d] = ps; const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; const n: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n) || 1;
    const k = ps.map((p) => this.point(p, [n[0] / l, n[1] / l, n[2] / l], c)); for (let i = 2; i < k.length; i++) this.i.push(k[0], k[i - 1], k[i]); return this;
  }
  box([x0, y0, z0]: V3, [x1, y1, z1]: V3, c: V3, top = c) {
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], top); this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c); this.face([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], c);
    this.face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], c); return this.face([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], c);
  }
  /** Round: from ring to ring, each [radius, height]; smooth to look at. */
  round(at: V3, rings: [number, number][], sides: number, c: V3, cap?: V3) {
    for (let k = 1; k < rings.length; k++) { const [r0, z0] = rings[k - 1], [r1, z1] = rings[k]; const slope = Math.atan2(r0 - r1, z1 - z0); const base = this.v.length / 9;
      for (let j = 0; j <= sides; j++) { const t = (j / sides) * Math.PI * 2, x = Math.cos(t), y = Math.sin(t); const n: V3 = [x * Math.cos(slope), y * Math.cos(slope), Math.sin(slope)]; this.point([at[0] + x * r0, at[1] + y * r0, at[2] + z0], n, c); this.point([at[0] + x * r1, at[1] + y * r1, at[2] + z1], n, c); }
      for (let j = 0; j < sides; j++) { const a = base + j * 2; this.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    if (cap) { const [r, z] = rings.at(-1)!; this.face(Array.from({ length: sides }, (_, j) => { const t = (j / sides) * Math.PI * 2; return [at[0] + Math.cos(t) * r, at[1] + Math.sin(t) * r, at[2] + z] as V3; }), cap); } return this;
  }
  /** A ball: smooth, or with fewer sides for things far away. */
  ball(at: V3, r: number, c: V3, flat = 1, smooth = true) {
    const t = (1 + Math.sqrt(5)) / 2; let vs: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    let fs = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const mids = new Map<string, number>(); const mid = (a: number, b: number) => { const k = a < b ? `${a},${b}` : `${b},${a}`; let m = mids.get(k); if (m === undefined) { m = vs.push([0, 1, 2].map((i) => (vs[a][i] + vs[b][i]) / 2) as V3) - 1; mids.set(k, m); } return m; };
    if (smooth) fs = fs.flatMap(([a, b, d]) => { const x = mid(a, b), y = mid(b, d), z = mid(d, a); return [[a, x, z], [b, y, x], [d, z, y], [x, y, z]]; }); vs = vs.map((p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; });
    const base = this.v.length / 9; for (const n of vs) this.point([at[0] + n[0] * r, at[1] + n[1] * r, at[2] + n[2] * r * flat], n, c); for (const f of fs) this.i.push(...f.map((k) => base + k)); return this;
  }
  /** A band along a line, from its two edges at each place. */
  band(edges: [V3, V3][], n: (k: number) => V3, c: V3) { const b = this.v.length / 9; edges.forEach(([p, q], k) => { this.point(p, n(k), c); this.point(q, n(k), c); if (k) { const a = b + k * 2; this.i.push(a - 2, a - 1, a, a - 1, a + 1, a); } }); return this; }
}
const W: V3 = [1, 1, 1], BARK = hex("#b59c8c");
/** Trees one metre high, a round one and a pine, and simpler ones for far away: the leaves are white here and take each tree's own green. */
const TREES = {
  round: () => new Shape().round([0, 0, 0], [[0.036, 0], [0.026, 0.34]], 5, BARK).ball([0, 0, 0.62], 0.27, W, 1.4).ball([0.13, 0.06, 0.47], 0.19, W, 1.15).ball([-0.12, -0.08, 0.5], 0.2, W, 1.2).ball([0.01, -0.14, 0.7], 0.17, W, 1.2),
  pine: () => new Shape().round([0, 0, 0], [[0.03, 0], [0.026, 0.2]], 5, BARK).round([0, 0, 0], [[0.23, 0.14], [0.07, 0.5]], 9, W).round([0, 0, 0], [[0.185, 0.36], [0.05, 0.74]], 9, W).round([0, 0, 0], [[0.135, 0.6], [0.004, 1]], 9, W),
  "round-far": () => new Shape().round([0, 0, 0], [[0.034, 0], [0.026, 0.3]], 3, BARK).ball([0, 0, 0.61], 0.3, W, 1.28, false), "pine-far": () => new Shape().round([0, 0, 0], [[0.21, 0.12], [0.004, 1]], 6, W),
}; type Tree = keyof typeof TREES; const KINDS = Object.keys(TREES) as Tree[];

/** A soft ring on the ground around the bus, radius 1: east, north, up, red, green, blue, alpha. */
function ring() {
  const v: number[] = [], i: number[] = [], n = 64; const bands: [number, number, V3][] = [[0.3, 0, hex(LOOK.glow)], [0.86, 0.3, hex(LOOK.glow)], [0.87, 0.75, W], [0.95, 0.75, W], [1, 0, W]];
  for (const [r, a, c] of bands) for (let j = 0; j < n; j++) { const t = (j / n) * Math.PI * 2; v.push(Math.cos(t) * r, Math.sin(t) * r, 0, c[0] * a, c[1] * a, c[2] * a, a); }
  for (let b = 1; b < bands.length; b++) for (let j = 0; j < n; j++) { const k = (j + 1) % n, p = (b - 1) * n; i.push(p + j, p + n + j, p + k, p + k, p + n + j, p + n + k); } return { v, i };
}
/** The school bus, 9 metres long, its front to the north. */
function busShape() {
  const s = new Shape(); const Y = hex("#ffc21a"), Y2 = hex("#ffd34f"), K = hex("#20242d"), G = hex("#31475c"), R = hex("#e5342b"), L = hex("#fff6d8");
  for (const x of [-1.2, 1.2]) for (const y of [-2.7, 2.9]) { const w = 0.34; const rings = 14; const base: V3[] = [], out: V3[] = []; for (let j = 0; j < rings; j++) { const t = (j / rings) * Math.PI * 2; base.push([x - Math.sign(x) * w, y + Math.cos(t) * 0.56, 0.56 + Math.sin(t) * 0.56]); out.push([x + Math.sign(x) * 0.06, y + Math.cos(t) * 0.56, 0.56 + Math.sin(t) * 0.56]); }
    s.face(x > 0 ? out : [...out].reverse(), K); for (let j = 0; j < rings; j++) { const k = (j + 1) % rings; s.face(x > 0 ? [base[j], base[k], out[k], out[j]] : [base[k], base[j], out[j], out[k]], K); } const hub = out.map(([hx, hy, hz]) => [hx + Math.sign(x) * 0.02, y + (hy - y) * 0.45, 0.56 + (hz - 0.56) * 0.45] as V3); s.face(x > 0 ? hub : hub.reverse(), hex("#d5dae2")); }
  s.box([-1.25, -4.4, 0.5], [1.25, 2.5, 2.7], Y); // the body, its roof with soft edges, then the bonnet
  const roof = (z: number, i: number): V3[] => [[-1.25 + i, -4.4 + i, z], [1.25 - i, -4.4 + i, z], [1.25 - i, 2.5 - i * 0.6, z], [-1.25 + i, 2.5 - i * 0.6, z]]; const a = roof(2.7, 0), b = roof(3.05, 0.3); for (let j = 0; j < 4; j++) s.face([a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]], Y2); s.face(b, hex("#ffe083"));
  for (const y of [-3, 0.6]) s.box([-0.45, y - 0.4, 3.05], [0.45, y + 0.4, 3.15], hex("#fff1bf")); // the hatches in the roof
  s.box([-1.12, 2.5, 0.5], [1.12, 4.25, 1.55], Y, Y2); s.face([[-1.1, 2.505, 1.6], [1.1, 2.505, 1.6], [1.1, 2.505, 2.55], [-1.1, 2.505, 2.55]].reverse() as V3[], G); s.box([-1.05, 4.25, 0.62], [1.05, 4.32, 1.3], K); s.box([-1.3, 4.3, 0.45], [1.3, 4.45, 0.75], K); s.box([-1.3, -4.55, 0.45], [1.3, -4.4, 0.75], K);
  for (const x of [-0.8, 0.8]) { s.box([x - 0.2, 4.32, 0.9], [x + 0.2, 4.38, 1.2], L); s.box([x - 0.22, -4.46, 1], [x + 0.22, -4.4, 1.3], R); s.box([x - 0.18, -4.46, 2.4], [x + 0.18, -4.4, 2.6], hex("#ff8a1f")); }
  for (const x of [-1, 1]) { const o = x * 1.262; const quad = (y0: number, y1: number, z0: number, z1: number, c: V3) => { const q: V3[] = [[o, y0, z0], [o, y1, z0], [o, y1, z1], [o, y0, z1]]; s.face(x > 0 ? q : q.reverse(), c); }; for (let k = 0; k < 6; k++) quad(-4.1 + k * 1.08, -3.2 + k * 1.08, 1.75, 2.45, G); quad(-4.4, 2.5, 1.36, 1.46, K); quad(-4.4, 2.5, 0.92, 1.02, K); }
  s.face([[-1, -4.41, 1.65], [1, -4.41, 1.65], [1, -4.41, 2.3], [-1, -4.41, 2.3]], G); s.face([[-0.5, -4.415, 0.8], [0.5, -4.415, 0.8], [0.5, -4.415, 1.55], [-0.5, -4.415, 1.55]], Y2); return s;
}

/* ---- What the street map gives ---- */
type Poly = { type: string; coordinates: number[][] | number[][][] | number[][][][] }; export type Feat = { geometry: Poly; properties: Record<string, unknown> | null };
const kind = (f: Feat) => String(f.properties?.class ?? ""); const pathsOf = (g: Poly) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []) as number[][][];

/* ---- Trees: where they stand ---- */
const chance = (a: number, b: number, k: number) => { let h = (a * 374761393 + b * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const CELL = 9.5, PX = 2; // one tree at most every so many metres; metres of ground in a pixel of the plan
const GREEN: Record<string, number> = { wood: 0.8, grass: 0.22, farmland: 0.05, sand: 0, wetland: 0.15, rock: 0.02, ice: 0 };
const TOWN: Record<string, number> = { residential: 0.17, suburb: 0.17, neighbourhood: 0.17, school: 0.15, university: 0.2, college: 0.17, hospital: 0.15, cemetery: 0.3, commercial: 0.07, retail: 0.06, industrial: 0.05, pitch: 0, stadium: 0, playground: 0.1 };
const LEAF = [["#aed4a4", "#a0cb98", "#bcdcae", "#94c490", "#a9d198"].map(hex), ["#8ac296", "#7db68c", "#98caa0"].map(hex)];
export type Trees = Float32Array<ArrayBuffer>; export const EACH = 8; // numbers for each tree: east, north, height, turn, red, green, blue, pine or not
/** Plans the ground around a place from above (green land light, roads and houses black), then puts trees where it is light: the same place always gets the same
    trees. It works in small steps, so the map keeps moving on a slow phone. */
export async function plant(at: LL, home: LL, reach: number, most: number, get: (layer: string) => Feat[], ways: LL[][], gone: () => boolean): Promise<{ trees: Trees; longest: number } | null> {
  let t0 = performance.now(), longest = 0; const rest = async (always = false) => { const now = performance.now(); if (!always && now - t0 < 7) return gone(); longest = Math.max(longest, now - t0); await new Promise<void>((r) => setTimeout(r, 0)); t0 = performance.now(); return gone(); };
  const cos = Math.cos(rad(at[0])), X0 = mercX(at[1]) * EARTH, Y0 = mercY(at[0]) * EARTH; const n = Math.ceil((reach * 2) / PX);
  const c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d", { willReadFrequently: true }); if (!g) return null;
  const px = (lng: number) => ((mercX(lng) * EARTH - X0) * cos) / PX + n / 2, py = (lat: number) => ((mercY(lat) * EARTH - Y0) * cos) / PX + n / 2; const grey = (d: number) => { const v = Math.round(d * 255); return `rgb(${v},${v},${v})`; };
  /** The corners on the plan, and whether any of it is on the plan. */
  const place = (rings: number[][][]) => { let a = 1e9, b = 1e9, e = -1e9, f = -1e9; const out = rings.map((r) => r.map(([lng, lat]) => { const x = px(lng), y = py(lat); if (x < a) a = x; if (x > e) e = x; if (y < b) b = y; if (y > f) f = y; return [x, y]; })); return { out, x: a, y: b, w: e - a, h: f - b, on: e > -10 && f > -10 && a < n + 10 && b < n + 10 }; };
  const draw = (rings: number[][][]) => { g.beginPath(); for (const r of rings) r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); }; const areas = (f: Feat) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : []) as number[][][][];
  const fill = async (layer: string, d: (f: Feat) => number | undefined) => { const fs = get(layer); if (await rest()) return; for (const f of fs) { const v = d(f); if (v === undefined) continue; for (const a of areas(f)) { const p = place(a); if (!p.on) continue; g.fillStyle = grey(v); draw(p.out); g.fill("evenodd"); } if (await rest()) return; } };
  g.fillStyle = grey(0.1); g.fillRect(0, 0, n, n); g.lineCap = g.lineJoin = "round"; await fill("landuse", (f) => TOWN[kind(f)]); await fill("landcover", (f) => GREEN[kind(f)]); await fill("park", () => 0.36); if (gone()) return null;
  const all = get("transportation"); if (await rest()) return null; const roads: { p: number[][][]; w: number; big: boolean }[] = [];
  for (const f of all) { const k = kind(f); if (/ferry|aerialway/.test(k) || f.properties?.brunnel === "tunnel") continue; const p = place(pathsOf(f.geometry)); if (p.on) roads.push({ p: p.out, w: /path|pedestrian|track|rail|transit/.test(k) ? 2.5 : roadWidth(f.properties as { class?: string }), big: /primary|trunk|motorway|secondary|tertiary/.test(k) }); if (await rest()) return null; }
  for (const w of ways) { const p = place([w.map(([lat, lng]) => [lng, lat])]); if (p.on) roads.push({ p: p.out, w: 8, big: false }); }
  const pave = async (grow: number, tone: string, some: (r: { big: boolean }) => boolean) => { g.strokeStyle = tone; for (const r of roads) { if (!some(r)) continue; g.lineWidth = (r.w + grow) / PX; draw(r.p); g.stroke(); if (await rest()) return; } };
  await pave(30, grey(0.34), (r) => r.big); await fill("water", () => 0); if (gone()) return null; // trees along the bigger roads
  const houses = get("building"); if (await rest(true)) return null; g.fillStyle = g.strokeStyle = "#000"; g.lineWidth = 3;
  for (const f of houses) { for (const a of areas(f)) { const p = place(a); if (!p.on) continue; if (p.w < 22 && p.h < 22) g.fillRect(p.x - 1.5, p.y - 1.5, p.w + 3, p.h + 3); else { draw(p.out); g.stroke(); g.fill("evenodd"); } } if (await rest()) return null; }
  await pave(7.5, "#000", () => true); if (await rest(true)) return null; const plan = g.getImageData(0, 0, n, n).data; if (await rest()) return null;
  const step = CELL / cos, out = from(home), [dx, dy] = out(...at); const found: number[][] = [];
  for (let i = Math.floor((X0 - reach / cos) / step); i * step < X0 + reach / cos; i++) { for (let j = Math.floor((Y0 - reach / cos) / step); j * step < Y0 + reach / cos; j++) {
    const x = ((i + 0.15 + chance(i, j, 1) * 0.7) * step - X0) * cos, y = ((j + 0.15 + chance(i, j, 2) * 0.7) * step - Y0) * cos; const d = Math.hypot(x, y); if (d > reach) continue; const a = Math.floor(x / PX + n / 2), b = Math.floor(y / PX + n / 2); if (a < 0 || b < 0 || a >= n || b >= n) continue;
    const want = plan[(b * n + a) * 4] / 255; if (!want || chance(i, j, 3) > want) continue; const pine = chance(i >> 2, j >> 2, 6) * 0.6 + chance(i, j, 7) * 0.4 > 0.8; const cs = LEAF[+pine]; const h = 6.5 + chance(i, j, 4) * 5.5; found.push([dx + x, dy - y, pine ? h * 1.25 : h, chance(i, j, 5) * 6.28, ...cs[Math.floor(chance(i, j, 9) * cs.length)], +pine, d]);
  } if (await rest()) return null; }
  if (found.length > most) found.sort((a, b) => a[EACH] - b[EACH]).length = most; const trees = new Float32Array(found.length * EACH); found.forEach((t, k) => trees.set(t.slice(0, EACH), k * EACH)); return { trees, longest: Math.max(longest, performance.now() - t0) };
}

/* ---- Flyovers ---- */
/** The roads that can carry a flyover, for asking the street map. */
export const CARRY = ["all", ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]]], ["!=", ["coalesce", ["get", "brunnel"], ""], "tunnel"]];
/** The flyovers, from those roads. */
export const flyovers = (roads: Feat[]) => decks(roads.flatMap((f) => pathsOf(f.geometry).filter((l) => l.length > 1).map((l) => ({ line: l.map(([a, b]) => [b, a] as LL), bridge: f.properties?.brunnel === "bridge", w: roadWidth(f.properties as { class?: string }) }))));
export type Way = { pts: LL[]; kind: string };
/** The flyovers as shapes: road, walls, lane lines and pillars; their shadows on the ground; and the way in blue where it goes over them. Soft shapes are east, north, up, red, green, blue, alpha. */
function build(all: Deck[], ways: Way[], home: LL) {
  const solid = new Shape(), soft = { v: [] as number[], i: [] as number[] }, strip = { v: [] as number[], i: [] as number[] }; const out = from(home); const UP: V3 = [0, 0, 1], TAR = hex(LOOK.tarMain), WALL = hex(LOOK.wall), EDGE = hex(LOOK.edge);
  const veil = (to: typeof soft, edges: [V3, V3][], c: V3, a: (k: number) => [number, number]) => { const b = to.v.length / 7; edges.forEach(([p, q], k) => { const [x, y] = a(k); to.v.push(...p, c[0] * x, c[1] * x, c[2] * x, x, ...q, c[0] * y, c[1] * y, c[2] * y, y); if (k) { const e = b + k * 2; to.i.push(e - 2, e - 1, e, e - 1, e + 1, e); } }); };
  for (const d of all) {
    const at = (m: number) => { const g = along(d.line, m, d.stones), p = along(d.line, Math.max(0, m - 2.5), d.stones).dir, q = along(d.line, Math.min(d.len, m + 2.5), d.stones).dir; const t = rad(p + (((q - p + 540) % 360) - 180) / 2); const [x, y] = out(...g.at); return { x, y, nx: -Math.cos(t), ny: Math.sin(t), h: bridgeHeight(d, m), m }; }; type At = ReturnType<typeof at>;
    const many = Math.max(2, Math.ceil(d.len / 4)); const s = Array.from({ length: many + 1 }, (_, k) => at((k / many) * d.len)); const a = d.w / 2 + 0.3; const P = (p: At, side: number, up: number): V3 => [p.x + p.nx * side, p.y + p.ny * side, p.h + up];
    const tall = (p: At) => 0.1 + 0.85 * Math.min(1, p.h / 1.2), deep = (p: At) => (p.m < d.from || p.m > d.to ? p.h : Math.min(p.h, 1.3)); // the climb stands on earth, the bridge is open under it
    solid.band(s.map((p) => [P(p, a, 0.03), P(p, -a, 0.03)]), () => UP, TAR);
    for (const e of [1, -1]) { const face = (k: number, f: number): V3 => [s[k].nx * e * f, s[k].ny * e * f, 0]; solid.band(s.map((p) => [P(p, e * a, 0), P(p, e * a, tall(p))]), (k) => face(k, -1), WALL).band(s.map((p) => [P(p, e * a, tall(p)), P(p, e * (a + 0.5), tall(p))]), () => UP, WALL).band(s.map((p) => [P(p, e * (a + 0.5), tall(p)), P(p, e * (a + 0.5), -deep(p))]), (k) => face(k, 1), WALL);
      solid.band(s.map((p) => [P(p, e * (a - 0.75), 0.08), P(p, e * (a - 0.55), 0.08)]), () => UP, EDGE); }
    for (let m = 3; m < d.len - 5; m += 9) solid.band([at(m), at(m + 3.8)].map((p) => [P(p, 0.12, 0.08), P(p, -0.12, 0.08)]), () => UP, W); // the white dashes
    const posts = 2 * Math.max(1, Math.round((d.to - d.from) / 60)) + 1; for (let k = 1; k < posts; k++) { const p = at(d.from + (k / posts) * (d.to - d.from)); if (p.h > 2.6) solid.box([p.x - 0.7, p.y - 0.7, 0], [p.x + 0.7, p.y + 0.7, p.h - 1], hex("#d3d4d3")); }
    const lie = (p: At, side: number): V3 => [p.x + p.nx * side + p.h * 0.55, p.y + p.ny * side + p.h * 0.43, 0.05]; const dark = (k: number) => 0.3 * Math.min(1, s[k].h / 2), S = hex("#16202a"), w = a + 0.5; // the shadow
    veil(soft, s.map((p) => [lie(p, w + 1.8), lie(p, w)]), S, (k) => [0, dark(k)]); veil(soft, s.map((p) => [lie(p, w), lie(p, -w)]), S, (k) => [dark(k), dark(k)]); veil(soft, s.map((p) => [lie(p, -w), lie(p, -w - 1.8)]), S, (k) => [dark(k), 0]);
    for (const [name, colour, edge] of [["trail", LOOK.went, LOOK.went], ["other", LOOK.other, "#77849a"], ["road", LOOK.way, LOOK.wayEdge]] as const) for (const l of ways) { if (l.kind !== name || l.pts.length < 2) continue; const st = milestones(l.pts); if (nearest(l.pts, along(d.line, d.len / 2, d.stones).at, 0, st).off > d.len / 2 + 9) continue;
      const on = s.map((p) => { const g = along(d.line, p.m, d.stones); return onLine(l.pts, st, g.at, g.dir) !== null; }); let run: At[] = []; const close = () => { if (run.length > 1) { veil(strip, run.map((p) => [P(p, WAY / 2 + 0.45, 0.1), P(p, -WAY / 2 - 0.45, 0.1)]), hex(edge), () => [0.92, 0.92]); veil(strip, run.map((p) => [P(p, WAY / 2, 0.12), P(p, -WAY / 2, 0.12)]), hex(colour), () => [0.95, 0.95]); } run = []; }; s.forEach((p, k) => (on[k] ? run.push(p) : close())); close(); }
  }
  return { solid, soft, strip };
}

/* ---- The layer ---- */
const LIGHT = `const vec3 SUN = normalize(vec3(-.45, -.35, .82));
vec3 lit(vec3 c, vec3 n) { float d = max(dot(n, SUN), 0.), up = n.z * .5 + .5; return c * (.78 + .13 * up + .17 * d); }`;
const TREE_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec4 at; layout(location=4) in vec3 leaf;
uniform mat4 m; uniform vec3 eye; uniform vec3 mist; uniform vec2 haze; out vec3 col;
${LIGHT}
void main() { float a = cos(at.w), b = sin(at.w); mat2 r = mat2(a, b, -b, a); float d = distance(at.xy, eye.xy); float grow = smoothstep(18., 45., distance(vec3(at.xy, at.z * .6), eye));
  vec3 q = p * at.z * grow; q.xy = r * q.xy + at.xy; vec3 k = vec3(r * n.xy, n.z); bool bark = c.g < .9; vec3 base = bark ? c : leaf * mix(.86, 1.08, smoothstep(.25, .95, p.z)); col = mix(lit(base, k), mist, smoothstep(haze.x, haze.y, d) * .7); gl_Position = m * vec4(q, 1.); }`;
const PLAIN_F = `#version 300 es
precision mediump float; in vec3 col; out vec4 o; void main() { o = vec4(col, 1.); }`;
const SHADE_V = `#version 300 es
layout(location=0) in vec2 p; layout(location=3) in vec4 at; uniform mat4 m; uniform vec3 eye; uniform vec2 haze; out vec2 uv; out float k;
void main() { uv = p; float d = distance(at.xy, eye.xy); k = .24 * (1. - smoothstep(haze.x * .6, haze.x, d)) * smoothstep(18., 45., d); vec2 q = at.xy + vec2(.16, .13) * at.z + p * at.z * vec2(.38, .34); gl_Position = m * vec4(q, .05, 1.); }`;
const SHADE_F = `#version 300 es
precision mediump float; in vec2 uv; in float k; out vec4 o; void main() { float a = k * (1. - smoothstep(.35, 1., length(uv))); o = vec4(vec3(.09, .16, .1) * a, a); }`;
const SOLID_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; uniform mat4 m; uniform vec3 eye; uniform vec3 mist; uniform vec2 haze; out vec3 col;
${LIGHT}
void main() { col = mix(min(lit(c, n) * 1.07, vec3(1.)), mist, smoothstep(haze.x, haze.y, distance(p.xy, eye.xy)) * .7); gl_Position = m * vec4(p, 1.); }`;
const VEIL_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec4 c; uniform mat4 m; uniform vec4 at; out vec4 col; void main() { col = c; gl_Position = m * vec4(p * at.w + at.xyz, 1.); }`;
const VEIL_F = `#version 300 es
precision mediump float; in vec4 col; out vec4 o; void main() { o = col; }`;
const THING_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; uniform mat4 m; uniform vec4 at; uniform vec2 size; uniform float grey; out vec3 col;
${LIGHT}
void main() { float a = cos(at.w), b = sin(at.w); mat2 r = mat2(a, -b, b, a); vec3 q = vec3(r * (p.xy * size.x) + at.xy, p.z * size.y + at.z); vec3 k = vec3(r * n.xy, n.z); vec3 l = lit(c, k) * 1.02; col = mix(l, vec3(dot(l, vec3(.33))), grey); gl_Position = m * vec4(q, 1.); }`;
const MIST_V = `#version 300 es
uniform float line; uniform float deep; out float y; void main() { vec2 q = vec2(gl_VertexID % 2 == 0 ? -1. : 1., gl_VertexID < 2 ? -1. : 1.); y = q.y - line; gl_Position = vec4(q, deep, 1.); }`;
const MIST_F = `#version 300 es
precision mediump float; in float y; uniform vec3 mist; out vec4 o; void main() { float a = y < 0. ? exp(y * 7.5) : exp(-y * 9.); o = vec4(mist * a, a); }`;

export type Thing = { id: string; at: LL; dir: number; dim?: boolean };
type Gl = WebGL2RenderingContext; type Mesh = { vao: WebGLVertexArrayObject; n: number; bufs: WebGLBuffer[] }; type Prog = { p: WebGLProgram; u: (name: string) => WebGLUniformLocation | null };
const NEAR = 430; // metres from the camera: trees nearer than this are drawn in full
/** The layer: give it trees and bridges now and then, and where the buses are for every picture. */
export class Scene implements CustomLayerInterface {
  id = "scene"; type = "custom" as const; renderingMode = "3d" as const; things: Thing[] = []; showTrees = true; /** Pixels: how long the bus is, at least. */ size = 100;
  private map!: GlMap; private gl!: Gl; private prog: Record<string, Prog> = {}; private mesh: Record<string, Mesh> = {}; private many = {} as Record<Tree, { buf: WebGLBuffer; n: number }>;
  private trees: Trees = new Float32Array(); private decks: Deck[] = []; ways: Way[] = []; private stale = { trees: false, decks: false }; private seen = [1e9, 0, 0, 0]; private readonly mist = hex(LOOK.mist);
  constructor(readonly home: LL) {}
  get count() { return this.trees.length / EACH; }
  setTrees(t: Trees) { this.trees = t; this.stale.trees = true; this.map?.triggerRepaint(); }
  setBridges(d: Deck[]) { if (d.length === this.decks.length && d.every((x, k) => x.len === this.decks[k].len && x.box[0] === this.decks[k].box[0])) return; this.decks = d; this.stale.decks = true; this.map?.triggerRepaint(); }
  setWays(w: Way[]) { this.ways = w; this.stale.decks = true; this.map?.triggerRepaint(); }
  /** How high the road is here for someone going this way: above the ground on a flyover. */
  height(p: LL, dir: number) { for (const d of this.decks) { if (p[0] < d.box[0] || p[1] < d.box[1] || p[0] > d.box[2] || p[1] > d.box[3]) continue; const m = onLine(d.line, d.stones, p, dir); if (m !== null) return bridgeHeight(d, m); } return 0; }

  onAdd(map: GlMap, context: WebGL2RenderingContext) {
    this.map = map; const gl = (this.gl = context); const make = (vs: string, fs: string): Prog => {
      const p = gl.createProgram()!; for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`3D map: ${gl.getProgramInfoLog(p) ?? ""}`);
      const seen = new Map<string, WebGLUniformLocation | null>(); return { p, u: (name) => { if (!seen.has(name)) seen.set(name, gl.getUniformLocation(p, name)); return seen.get(name)!; } };
    };
    this.prog = { tree: make(TREE_V, PLAIN_F), shade: make(SHADE_V, SHADE_F), solid: make(SOLID_V, PLAIN_F), veil: make(VEIL_V, VEIL_F), thing: make(THING_V, PLAIN_F), mist: make(MIST_V, MIST_F) };
    for (const k of KINDS) { this.many[k] = { buf: gl.createBuffer()!, n: 0 }; this.mesh[k] = this.upload(TREES[k](), [3, 3, 3], k); }
    for (const k of ["round", "pine"] as const) this.mesh[`${k}-shade`] = this.upload({ v: [-1, -1, 1, -1, -1, 1, 1, 1], i: [0, 1, 2, 1, 3, 2] }, [2], k);
    this.mesh.ring = this.upload(ring(), [3, 4]); this.mesh.bus = this.upload(busShape(), [3, 3, 3]); this.mesh.mist = { vao: gl.createVertexArray()!, n: 4, bufs: [] }; this.stale = { trees: true, decks: true };
  }
  /** Sends a shape to the graphics chip: `parts` says how many numbers each thing about a corner takes, `per` whose trees it is drawn for. */
  private upload(s: { v: number[]; i: number[] }, parts: number[], per?: Tree): Mesh {
    const gl = this.gl, vao = gl.createVertexArray()!, v = gl.createBuffer()!, i = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.v), gl.STATIC_DRAW); const all = parts.reduce((a, b) => a + b, 0) * 4; let at = 0;
    parts.forEach((size, k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, size, gl.FLOAT, false, all, at); at += size * 4; }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(s.i), gl.STATIC_DRAW);
    if (per) { gl.bindBuffer(gl.ARRAY_BUFFER, this.many[per].buf); for (const [k, size, off] of [[3, 4, 0], [4, 3, 16]]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, size, gl.FLOAT, false, 28, off); gl.vertexAttribDivisor(k, 1); } } gl.bindVertexArray(null); return { vao, n: s.i.length, bufs: [v, i] };
  }
  private drop(m?: Mesh) { if (m) { this.gl.deleteVertexArray(m.vao); for (const b of m.bufs) this.gl.deleteBuffer(b); } }
  onRemove() { for (const p of Object.values(this.prog)) this.gl.deleteProgram(p.p); for (const m of Object.values(this.mesh)) this.drop(m); for (const b of Object.values(this.many)) this.gl.deleteBuffer(b.buf); }
  /** Which trees to draw: only those in sight, near ones in full and far ones simpler. Worked out again when the camera has moved. */
  private arrange(eye: V3, turn: number, side: number) {
    const [x0, y0, t0, s0] = this.seen; if (!this.stale.trees && Math.hypot(eye[0] - x0, eye[1] - y0) < 25 && Math.abs(turn - t0) < 0.07 && Math.abs(side - s0) < 0.05) return; this.stale.trees = false; this.seen = [eye[0], eye[1], turn, side];
    const t = this.trees, fx = Math.sin(turn), fy = Math.cos(turn); const list: Record<Tree, number[]> = { round: [], pine: [], "round-far": [], "pine-far": [] };
    for (let k = 0; k < t.length; k += EACH) { const x = t[k] - eye[0], y = t[k + 1] - eye[1], ahead = x * fx + y * fy; if (ahead < -20 || Math.abs(x * fy - y * fx) > ahead * (side + 0.1) + 50) continue; const name = t[k + 7] ? "pine" : "round"; list[ahead < NEAR ? name : `${name}-far` as const].push(k); }
    const gl = this.gl; for (const name of KINDS) { const l = list[name], out = new Float32Array(l.length * 7); l.forEach((k, j) => out.set(t.subarray(k, k + 7), j * 7)); gl.bindBuffer(gl.ARRAY_BUFFER, this.many[name].buf); gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW); this.many[name].n = l.length; }
  }

  render(gl: Gl, o: { defaultProjectionData: { mainMatrix: ArrayLike<number> }; fov: number }) {
    const map = this.map, mid = map.getCenter(), zoom = map.getZoom(), pitch = rad(map.getPitch()), turn = rad(map.getBearing()), { clientHeight: height, clientWidth: width } = map.getContainer(), home = this.home;
    const s = 1 / (EARTH * Math.cos(rad(home[0]))); const ox = mercX(home[1]), oy = mercY(home[0]); const a = o.defaultProjectionData.mainMatrix; // in full numbers first: a float is only right to 2 metres on the whole earth
    const m = new Float32Array(16); for (let r = 0; r < 4; r++) { m[r] = a[r] * s; m[4 + r] = -a[4 + r] * s; m[8 + r] = a[8 + r] * s; m[12 + r] = a[r] * ox + a[4 + r] * oy + a[12 + r]; }
    const local = from(home); const ppm = pxPerMetre(zoom, mid.lat); const away = (0.5 * height) / Math.tan(o.fov / 2) / ppm; const [cx, cy] = local(mid.lat, mid.lng); const back = away * Math.sin(pitch);
    const eye: V3 = [cx - Math.sin(turn) * back, cy - Math.cos(turn) * back, away * Math.cos(pitch)]; const near = zoom >= FLAT;
    if (this.stale.decks) { this.stale.decks = false; const b = build(this.decks, this.ways, home); for (const k of ["deck", "soft", "strip"]) this.drop(this.mesh[k]); this.mesh.deck = this.upload(b.solid, [3, 3, 3]); this.mesh.soft = this.upload(b.soft, [3, 4]); this.mesh.strip = this.upload(b.strip, [3, 4]); }
    if (near && this.showTrees) this.arrange(eye, turn, (Math.tan(o.fov / 2) * width) / height);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);
    const use = (name: string) => { const p = this.prog[name]; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u("m"), false, m); gl.uniform3fv(p.u("eye"), eye); gl.uniform3fv(p.u("mist"), this.mist); gl.uniform2f(p.u("haze"), 420, 1500); return p; };
    const draw = (name: string, times = 1) => { const me = this.mesh[name]; if (!me?.n || !times) return; gl.bindVertexArray(me.vao); if (times > 1 || name in this.many || name.endsWith("shade")) gl.drawElementsInstanced(gl.TRIANGLES, me.n, gl.UNSIGNED_INT, 0, times); else gl.drawElements(gl.TRIANGLES, me.n, gl.UNSIGNED_INT, 0); };
    if (near) {
      gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.uniform4f(use("veil").u("at"), 0, 0, 0, 1); draw("soft"); if (this.showTrees) { use("shade"); draw("round-shade", this.many.round.n); draw("pine-shade", this.many.pine.n); }
      gl.depthMask(true); use("solid"); draw("deck"); gl.depthMask(false); gl.uniform4f(use("veil").u("at"), 0, 0, 0, 1); draw("strip"); if (this.showTrees) { gl.depthMask(true); gl.enable(gl.CULL_FACE); use("tree"); for (const k of KINDS) draw(k, this.many[k].n); }
    }
    { // the mist hides where the map ends: over things far away, never over what is near
      const clip = (d: number) => { const x = cx + Math.sin(turn) * d, y = cy + Math.cos(turn) * d; const w = m[3] * x + m[7] * y + m[15]; return { w, y: (m[1] * x + m[5] * y + m[13]) / w, z: (m[2] * x + m[6] * y + m[14]) / w }; }; const end = clip(60_000), line = end.w > 0 ? end.y : 9;
      if (line < 1.7) { const deep = clip(Math.max(650, away * 2.2)); const p = this.prog.mist; gl.useProgram(p.p); gl.uniform1f(p.u("line"), line); gl.uniform1f(p.u("deep"), deep.w > 0 ? Math.min(0.99999, deep.z) : 0.99999); gl.uniform3fv(p.u("mist"), this.mist); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.bindVertexArray(this.mesh.mist.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }
    if (this.things.length) { // over everything: the bus is always in sight
      const all = this.things.map((t) => { const [x, y] = local(...t.at); return { ...t, x, y, z: near ? this.height(t.at, t.dir) : 0, size: Math.max(1.15, this.size / 9 / ppm) }; });
      gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); const r = use("veil"); for (const t of all) if (!t.dim) { gl.uniform4f(r.u("at"), t.x, t.y, t.z + 0.1, t.size * 7.6); draw("ring"); }
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); const p = use("thing");
      for (const t of all) { gl.uniform4f(p.u("at"), t.x, t.y, 0.1 + t.z, rad(t.dir)); gl.uniform2f(p.u("size"), t.size, t.size); gl.uniform1f(p.u("grey"), t.dim ? 0.75 : 0); draw("bus"); }
    }
    gl.bindVertexArray(null);
  }
}
