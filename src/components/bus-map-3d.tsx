"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import "./bus-3d.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as Ml from "maplibre-gl";
import type { Line, Mark } from "./bus-map";
import { CARRY, EACH, Scene, flyovers, plant, type Feat } from "./bus-3d-scene";
import { along, dirTo, far, fork, labels, milestones, moved, nearest, pxPerMetre, style3d, turnBy, type LL } from "@/lib/map3d";

/* The bus map in 3D, seen from behind the bus as it drives: roads as wide as they are, with lane lines and flyovers, houses and trees, the way in blue,
   the next turn on a blue label. It takes the same marks and lines as the flat map (bus-map.tsx), which is shown instead when the phone can't draw this
   one, or the street map doesn't answer (`onFail`). It stays behind the bus until a finger moves the map; with several buses it shows them all, and a tap
   on one follows it. A driver never has to touch it: driving on brings the camera back behind the bus.
   The looks are in lib/map3d.ts; the trees, the flyovers and the bus in bus-3d-scene.ts. */
export type Card = { sign: "turn" | "round" | "flag" | "home"; side?: string; big: string; text: string; foot?: string };
export type Turn3D = { at: LL; text: string; far: string; side: string };
/** What only this map shows. `driver`: the reader sits in the bus, so the bus needs no name. */
export type Three = { driver?: boolean; card?: Card | null; turn?: Turn3D | null; words: { follow: string; whole: string; big: string; small: string } };
type Props = Three & { marks: Mark[]; lines?: Line[]; onLine?: (n: number) => void; credit?: boolean; label: string; height?: number | string; /** never: this phone can't draw it. Else it may work another time: the street map doesn't answer, or the phone is too slow now. */ onFail?: (never: boolean) => void };

type Car = { id: string; at: LL; dir: number; want: number; dim: boolean; a: LL; b: LL; line: LL[] | null; stones: number[]; from: number; to: number; t0: number; ms: number; seen: number };
type Pin = { id: string; lat: number; lng: number; label: string; kind: Mark["kind"] | "turn" | "way"; dim?: boolean; n?: number; side?: string; far?: string; pick?: number };
const START: LL = [-15.4167, 28.2833]; const TILT = 71; const ON_ROAD = 30; // metres: this close to the way, the bus is drawn on it
const TREMBLE = 30; // metres: a phone's place jumps about while the bus stands; it doesn't drive backwards, so less than this isn't shown
const TURN_AHEAD = 1200; // metres: the next turn gets its blue label on the map from here
const BACK_AFTER = { m: 60, ms: 12_000 }; // the driver looked around, and has driven on this far for this long: back behind the bus
/** How near the camera is, for a map this many pixels wide. */
const nearFor = (w: number) => 18.6 + Math.log2(Math.min(1100, Math.max(340, w)) / 380) * 0.55;
const FRAME = 27; // thousandths of a second between pictures, at least: about 30 a second is smooth, and easy on the battery
const TOO_SLOW = 62, HOPELESS = 200, WELL = 50; // thousandths of a second for a picture: more than the first and there is less to draw; more than the second with the least to draw, and the flat map is shown; less than the third, and there may be more again
const icon = (p: string, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const HOME = `<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`;
const FLAG = `<path d="M4 22V4"/><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1"/>`;
const UP = `<path d="M12 21V4M5 11l7-7 7 7"/>`, ROUND = `<circle cx="12" cy="14" r="5.5"/><path d="M12 8.5V2.500M8.500 5.500l3.500-3 3.500 3"/>`;
const BIGGER = `<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>`, SMALLER = `<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>`;
const SIGN: Record<Card["sign"], string> = { turn: UP, round: ROUND, flag: FLAG, home: HOME };
const PLACE: Record<string, string> = {
  school: icon(`<path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M18 5v16"/><path d="m4 6 7.106-3.79a2 2 0 0 1 1.788 0L20 6"/><path d="m6 11-3.52 2.147a1 1 0 0 0-.48.854V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a1 1 0 0 0-.48-.853L18 11"/><path d="M6 5v16"/><circle cx="12" cy="9" r="2"/>`),
  spot: icon(HOME), start: icon(FLAG), done: icon(`<path d="M20 6 9 17l-5-5"/>`),
};
const ARROW: Record<string, number> = { left: -90, "slight left": -45, "sharp left": -135, right: 90, "slight right": 45, "sharp right": 135, uturn: 180 };

/** The white label behind a street's name, with a point under it, and the green one behind a road number: drawn once, then stretched to the words. */
function plate(shield: boolean) {
  const r = 3, w = shield ? 34 : 66, h = shield ? 26 : 42; const c = document.createElement("canvas"); c.width = w * r; c.height = h * r; const g = c.getContext("2d", { willReadFrequently: true })!; g.scale(r, r);
  if (shield) { g.fillStyle = "#fff"; g.beginPath(); g.roundRect(1, 1, 32, 24, 7); g.fill(); g.fillStyle = "#1c7a4a"; g.beginPath(); g.roundRect(3, 3, 28, 20, 5); g.fill(); }
  else { g.shadowColor = "rgba(20,30,50,.35)"; g.shadowBlur = 5 * r; g.shadowOffsetY = 1.5 * r; g.fillStyle = "#fff"; g.beginPath(); g.roundRect(5, 4, 56, 26, 5); g.moveTo(27, 29.5); g.lineTo(33, 36.5); g.lineTo(39, 29.5); g.closePath(); g.fill(); }
  const x = (v: number[]) => v.map((k) => k * r) as [number, number]; const data = g.getImageData(0, 0, c.width, c.height);
  return { data, options: { pixelRatio: r, stretchX: shield ? [x([10, 24])] : [x([13, 23]), x([43, 53])], stretchY: [shield ? x([10, 16]) : x([12, 22])], content: (shield ? [5, 4, 29, 22] : [8, 6, 58, 28]).map((k) => k * r) as [number, number, number, number] } };
}
/** Fills a label standing on the map. */
function write(el: HTMLElement, x: Pin) {
  el.className = `${[...el.classList].filter((k) => k.startsWith("maplibregl") || k === "b3-off").join(" ")} b3-tag b3-${x.kind}${x.dim ? " b3-dim" : ""}`; el.dataset.mark = x.kind;
  const words = document.createElement("span"), sign = document.createElement("i"); words.textContent = x.kind === "stop" ? x.label.replace(/^\d+\. /, "") : x.label; // the number stands beside it
  if (x.kind === "turn") { sign.innerHTML = icon(UP, 22); sign.style.transform = `rotate(${ARROW[x.side ?? ""] ?? 0}deg)`; const b = document.createElement("b"); b.textContent = x.far ?? ""; words.prepend(b); }
  else if (x.kind === "stop") { if (x.dim) sign.innerHTML = PLACE.done; else sign.textContent = x.n ? String(x.n) : ""; } else sign.innerHTML = PLACE[x.kind] ?? "";
  el.replaceChildren(...(sign.childNodes.length ? [sign, words] : [words]));
}

export function BusMap3D({ marks, lines = [], onLine, credit, label, height = 440, onFail, driver = false, card = null, turn = null, words }: Props) {
  const box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null); const map = useRef<Ml.Map | null>(null); const lib = useRef<typeof Ml | null>(null); const scene = useRef<Scene | null>(null); const run = useRef<() => void>(() => {});
  const [ready, setReady] = useState(false); const [again, setAgain] = useState(0); const [big, setBig] = useState(false);
  const cars = useRef(new Map<string, Car>()); const pins = useRef(new Map<string, { m: Ml.Marker; key: string; room: number; off: boolean }>()); const eye = useRef({ zoom: 18, dir: 0, live: false, fitted: "", wide: 0, tall: 440, fresh: true, kept: { at: START, dir: 0, t: 0 }, marks }); const away = useRef<{ at: LL; t: number } | null>(null);
  // The bus the camera stays behind: the one tapped, else the only one. "all": everything in sight. "free": a finger moved the map, so it stays where it is.
  const [choice, setChoice] = useState<string>(""); const buses = marks.filter((x) => x.kind === "bus"); const only = driver || buses.length === 1;
  const follow = buses.find((x) => x.id === choice)?.id ?? (choice === "all" || choice === "free" || !only ? null : (buses[0]?.id ?? null));
  const now = useRef({ marks, follow, onLine, onFail }); now.current = { marks, follow, onLine, onFail };

  useEffect(() => { // the map itself, once
    let gone = false, frame = 0, drawn = false, some = false, bad = 0; let watch: ResizeObserver | null = null, lifting: ReturnType<typeof setTimeout> | undefined; const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (f: () => void, ms: number) => { timers.push(setTimeout(() => { if (!gone) f(); }, ms)); }; const giveUp = (why: "never" | "now" | "slow") => { if (gone || (why === "now" && (drawn || some))) return; gone = true; now.current.onFail?.(why === "never"); };
    if (typeof WebGL2RenderingContext === "undefined") { giveUp("never"); return; }
    import("maplibre-gl").then((ml) => {
      if (gone || !box.current) return; ml.setWorkerUrl(`${location.origin}/maplibre/maplibre-gl-worker.mjs?v=${ml.getVersion()}`); lib.current = ml; // the copy scripts/maplibre-worker.mjs puts in public/
      const first = now.current.marks.find((x) => x.kind === "bus") ?? now.current.marks[0]; const at: LL = first ? [first.lat, first.lng] : START;
      const wide = box.current.clientWidth, near = nearFor(wide); const still = matchMedia("(prefers-reduced-motion: reduce)").matches; const ratio = Math.min(devicePixelRatio || 1, 2);
      let m: Ml.Map; try { m = new ml.Map({ container: box.current, style: style3d(at[0]), center: [at[1], at[0]], zoom: first ? near : 13, pitch: TILT, bearing: first?.dir ?? 0, maxPitch: 74, minZoom: 5, maxZoom: 20, attributionControl: false, pixelRatio: ratio, canvasContextAttributes: { antialias: ratio < 2 }, fadeDuration: 200, clickTolerance: 6 }); } catch { giveUp("never"); return; } // no graphics chip to draw with
      map.current = m; m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
      const sc = (scene.current = new Scene(at)); const full = Math.min(120, Math.max(84, wide * 0.24)); sc.size = full; const S = eye.current; Object.assign(S, { zoom: near, dir: first?.dir ?? 0, live: false, fitted: "", wide, tall: box.current.clientHeight, fresh: true });
      /** The streets are there: the map says so when it has nothing left to do, but while the bus drives on a slow phone that may never happen (see `lift`). */
      const done = () => { if (drawn || gone) return; drawn = true; if (box.current) box.current.dataset.drawn = "1"; plantSoon(true); };
      m.on("style.load", () => { try {
        for (const k of ["pill", "shield"]) { const p = plate(k === "shield"); m.addImage(k, p.data, p.options); } m.addLayer(sc); for (const l of labels(document.documentElement.lang || "en")) m.addLayer(l as unknown as Ml.LayerSpecification);
        m.addImage("clear", new ImageData(8, 8)); m.addSource("keep", { type: "geojson", maxzoom: 14, data: { type: "FeatureCollection", features: [] } }); // see-through labels under our own, so that street names stay away from them
        m.addLayer({ id: "keep", type: "symbol", source: "keep", layout: { "icon-image": "clear", "icon-text-fit": "both", "text-field": ["get", "room"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-offset": [0, -1.6], "text-allow-overlap": true, "icon-allow-overlap": true, "text-rotation-alignment": "viewport", "text-pitch-alignment": "viewport" }, paint: { "text-opacity": 0 } });
        m.once("idle", done); setReady(true);
      } catch { giveUp("never"); } }); // its graphics chip refuses the shapes
      m.on("error", (e) => { const x = e as unknown as { sourceId?: string; tile?: unknown }; if (x.sourceId === "omt" && (!x.tile || ++bad > 2)) giveUp("now"); }); later(() => giveUp("now"), 20_000); // the street map doesn't answer
      m.getCanvas().addEventListener("webglcontextrestored", () => { if (!gone) setAgain((n) => n + 1); }); // a phone may drop the drawing while the page sleeps

      // flyovers: when the street map has stopped coming in for a moment, and now and then while it comes
      const from = (layer: string, filter?: unknown) => m.querySourceFeatures("omt", { sourceLayer: layer, ...(filter ? { filter: filter as Ml.FilterSpecification } : {}) }) as unknown as Feat[]; let since = 0;
      const lift = () => { since = 0; if (!drawn && !gone && m.isSourceLoaded("omt")) later(done, 1500); if (!gone && m.getZoom() > 13.5 && from("transportation", ["all", CARRY, ["==", ["get", "brunnel"], "bridge"]]).length) sc.setBridges(flyovers(from("transportation", CARRY))); };
      m.on("sourcedata", (e) => { if (e.sourceId !== "omt" || !(e as { tile?: unknown }).tile) return; some = true; const t = performance.now(); since ||= t; clearTimeout(lifting); lifting = setTimeout(lift, Math.max(0, Math.min(350, since + 2000 - t))); });
      // trees: around the place the camera looks at, planted again when it has moved on; fewer on a phone
      const phone = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency ?? 4) <= 4; const reach = phone ? 700 : 900; let most = phone ? 1300 : 2600; let planted: LL | null = null, busy = false;
      const plantSoon = (always = false) => {
        const c = m.getCenter(), p = moved([c.lat, c.lng], m.getBearing(), 260);
        if (busy || gone || !sc.showTrees || m.getZoom() < 14.5 || (!always && planted && far(planted, p) < 220)) return; busy = true;
        const work = async () => { const t = performance.now(); const got = await plant(p, at, reach, most, from, sc.ways.map((w) => w.pts), () => gone); busy = false; if (gone || !got) return; planted = p; sc.setTrees(got.trees); if (box.current) box.current.dataset.trees = `${got.trees.length / EACH}:${Math.round(performance.now() - t)}:${Math.round(got.longest)}`; };
        if ("requestIdleCallback" in window) requestIdleCallback(() => void work(), { timeout: 1500 }); else setTimeout(() => void work(), 60);
      };
      m.on("idle", () => plantSoon()); timers.push(setInterval(() => { if (document.visibilityState === "visible" && m.isSourceLoaded("omt")) plantSoon(); }, 3000));

      // fingers: moving or turning the map lets go of the bus; zooming (two fingers) keeps it
      for (const k of ["dragstart", "rotatestart", "pitchstart"] as const) m.on(k, (e) => { const o = (e as { originalEvent?: Event }).originalEvent; if (!o) return; away.current = null; if (((o as TouchEvent).touches?.length ?? 1) > 1 && now.current.follow) S.live = false; else setChoice("free"); });
      m.on("zoomend", () => { if (now.current.follow) S.zoom = m.getZoom(); }); m.on("zoom", () => { const z = m.getZoom(); box.current?.classList.toggle("b3-far", z < 15); const size = full * Math.min(1, Math.max(0.62, 0.62 + (z - 14) * 0.25)); if (size === sc.size) return; sc.size = size; for (const c of cars.current.values()) pins.current.get(c.id)?.m.setOffset([0, size * -0.56]); });
      m.on("click", (e) => { const { x, y } = e.point; const bus = [...cars.current.values()].find((c) => { const q = m.project([c.at[1], c.at[0]]); return Math.hypot(q.x - x, q.y - y) < sc.size * 0.5; }); if (bus) { setChoice(bus.id); return; }
        const f = m.getLayer("other") && m.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]], { layers: ["other", "other-edge"] })[0]; if (f && typeof f.properties.pick === "number") now.current.onLine?.(f.properties.pick); });

      // labels: those behind the camera would turn up in the sky, and those far away would pile up at the horizon
      const reachOf = () => (1.5 * S.tall) / pxPerMetre(m.getZoom(), m.getCenter().lat); // metres from the camera to the middle
      const hide = () => {
        const c = m.getCenter(), a = reachOf(), b = (m.getBearing() * Math.PI) / 180, back = a * Math.sin((m.getPitch() * Math.PI) / 180), kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
        for (const p of pins.current.values()) { const l = p.m.getLngLat(), ahead = (l.lng - c.lng) * kx * Math.sin(b) + (l.lat - c.lat) * 110_574 * Math.cos(b) + back; const off = ahead < a * 0.25 || ahead > Math.max(700, a * 5); if (off !== p.off) { p.off = off; p.m.getElement().classList.toggle("b3-off", off); } }
      }; m.on("move", hide);
      /** Keeps the names of the streets away from our own labels, and from the ground behind the bus: there a name would be huge, and lie under the buttons. */
      const keepAway = (c: Car | undefined, t: number) => {
        const spot = (at: LL, n: number) => ({ type: "Feature" as const, properties: { room: `${"M".repeat(n)}\n${"M".repeat(n)}\nM` }, geometry: { type: "Point" as const, coordinates: [at[1], at[0]] } }); const list = [...pins.current.values()].filter((p) => !p.off).map((p) => { const l = p.m.getLngLat(); return spot([l.lat, l.lng], p.room); });
        if (c) { const a = (1.5 * S.tall) / pxPerMetre(S.zoom, c.at[0]), half = S.wide / pxPerMetre(S.zoom, c.at[0]) / 2, step = (170 * half * 2) / S.wide; for (const back of [0.09, 0.2, 0.31]) for (let x = -half + step / 2; x < half + step / 2; x += step) list.push(spot(moved(c.at, S.dir, -back * a, x), 13)); }
        S.fresh = false; S.kept = { at: c?.at ?? START, dir: S.dir, t }; (m.getSource("keep") as Ml.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: list });
      };

      // the picture: each bus glides to its newest place along the road, and the camera stays behind one
      const placeAt = (c: Car, t: number): { at: LL; dir?: number } => { const k = still ? 1 : Math.min(1, (t - c.t0) / c.ms); return c.line ? along(c.line, c.from + (c.to - c.from) * k, c.stones) : { at: [c.a[0] + (c.b[0] - c.a[0]) * k, c.a[1] + (c.b[1] - c.a[1]) * k] }; };
      let last = 0, mine = false, spent = 0, counted = 0, less = 0, strained = 0, easy = 0, ups = 0; const every = most;
      /** 0: everything. 1: a softer picture. 2: fewer trees too. 3: no trees, and the softest picture. */
      const draw = (n: number) => { less = n; strained = easy = 0; m.setPixelRatio(n ? Math.min(ratio, n < 3 ? 1.25 : 1) : ratio); sc.showTrees = n < 3; most = n < 2 ? every : 500; planted = null; plantSoon(true); if (box.current) box.current.dataset.less = String(n); };
      /** Too much for this phone, 5 seconds long: less to draw, and when the least is hopeless too, the flat map. A phone is often busy for a moment, so there is more again when all goes well. */
      const weigh = (past: number) => {
        spent += past; counted++; if (spent < 2500) return; const each = spent / counted; spent = counted = 0;
        if (each > TOO_SLOW) { easy = 0; if (++strained < 2) return; if (less < 3) draw(each > HOPELESS ? 3 : less + 1); else if (each > HOPELESS) giveUp("slow"); }
        else { strained = 0; easy = each < WELL ? easy + 1 : 0; if (less && easy > 4 && ups < 3) { ups++; draw(less - 1); } }
      };
      const step = (t: number) => {
        frame = 0; if (gone) return; const past = t - last; if (last && past < FRAME) { go(); return; } const dt = last ? Math.min(100, past) : 16; if (last && drawn && past < 5000) weigh(past); last = t; let moving = false;
        for (const c of cars.current.values()) {
          if (!still && t - c.t0 < c.ms) moving = true; const g = placeAt(c, t); c.at = g.at; c.want = g.dir ?? c.want;
          const d = turnBy(c.dir, c.want); c.dir += still ? d : d * (1 - Math.exp(-dt / 260)); if (Math.abs(d) > 0.5) moving = true; pins.current.get(c.id)?.m.setLngLat([c.at[1], c.at[0]]);
        }
        sc.things = [...cars.current.values()].map((c) => ({ id: c.id, at: c.at, dir: c.dir, dim: c.dim })); const c = now.current.follow ? cars.current.get(now.current.follow) : undefined;
        if (!c) { S.live = false; S.dir = m.getBearing(); }
        else if (!m.isMoving()) {
          const behind = (at: LL, dir: number) => ({ center: [at[1], at[0]] as [number, number], zoom: S.zoom, bearing: dir, pitch: TILT, padding: { top: S.tall * 0.48, bottom: 0, left: 0, right: 0 } }); const mid = m.getCenter();
          if (!S.live && drawn && !still && far([mid.lat, mid.lng], c.at) < 20_000) { const g = placeAt(c, t + 800); S.dir = g.dir ?? c.dir; m.easeTo({ ...behind(g.at, S.dir), duration: 800 }); } // back to the bus, to where it will be by then
          else { const d = turnBy(S.dir, c.dir); S.dir += still || !S.live ? d : d * (1 - Math.exp(-dt / 700)); if (Math.abs(d) > 0.3) moving = true; mine = true; m.jumpTo(behind(c.at, S.dir)); mine = false; }
          S.live = true;
        }
        hide(); if (S.fresh || (c && t - S.kept.t > 700 && (far(S.kept.at, c.at) > 12 || Math.abs(turnBy(S.kept.dir, S.dir)) > 25))) keepAway(c, t);
        m.triggerRepaint(); if (moving || m.isMoving()) go(); else last = 0;
      };
      const go = () => { if (!frame && !gone) frame = requestAnimationFrame(step); }; run.current = go; m.on("moveend", () => { if (now.current.follow && !mine) go(); });
      watch = new ResizeObserver(() => { const w = box.current?.clientWidth ?? 0; S.tall = box.current?.clientHeight || S.tall; if (w && S.wide && w !== S.wide) { S.zoom += nearFor(w) - nearFor(S.wide); S.wide = w; } S.fresh = true; m.resize(); go(); }); watch.observe(box.current); // a turned phone, or the big map
    }).catch(() => giveUp("now"));
    return () => { gone = true; cancelAnimationFrame(frame); clearTimeout(lifting); for (const t of timers) { clearTimeout(t); clearInterval(t); } watch?.disconnect(); pins.current.clear(); cars.current.clear(); map.current?.remove(); map.current = null; setReady(false); };
  }, [again]);

  useEffect(() => { // whose map this is; Mapbox asks for its name where its roads and traffic are shown
    const m = map.current, ml = lib.current; if (!ready || !m || !ml) return; const c = new ml.AttributionControl({ compact: true, ...(credit && { customAttribution: '&copy; <a href="https://www.mapbox.com/about/maps" target="_blank" rel="noreferrer">Mapbox</a>' }) }); m.addControl(c, "bottom-left");
    const fold = setTimeout(() => { const el = box.current?.querySelector(".maplibregl-ctrl-attrib"); el?.classList.remove("maplibregl-compact-show"); el?.removeAttribute("open"); }, 6000); return () => { clearTimeout(fold); if (map.current === m) m.removeControl(c); };
  }, [ready, credit]);

  useEffect(() => { const E = eye.current; E.live = false; E.fresh = true; if (follow && E.wide) E.zoom = nearFor(E.wide); }, [follow]); // another bus, or back to it: the camera goes there, as near as it was at first

  useEffect(() => { // while the camera is behind the bus, zooming keeps the bus where it is
    const m = map.current; if (!ready || !m) return; for (const h of [m.scrollZoom, m.touchZoomRotate]) { h.disable(); h.enable(follow ? { around: "center" } : undefined); }
  }, [ready, follow]);

  const drawing = lines.map((l) => [l.kind, l.pick, l.label, l.pts.length, l.pts[0], l.pts[l.pts.length >> 1], l.pts.at(-1)].join()).join("|"); // the page makes the same lines again at every position: they are drawn again only when they changed
  useEffect(() => { // the ways
    const m = map.current; if (!ready || !m) return; const list = lines.filter((l) => l.pts.length > 1); scene.current?.setWays(list.filter((l) => /^(road|other|trail)$/.test(l.kind)));
    (m.getSource("way") as Ml.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: list.map((l) => ({ type: "Feature" as const, properties: { kind: l.kind, ...(l.pick !== undefined && { pick: l.pick }) }, geometry: { type: "LineString" as const, coordinates: l.pts.map(([a, b]) => [b, a]) } })) });
  }, [ready, drawing]); // eslint-disable-line react-hooks/exhaustive-deps

  const tags = useMemo<Pin[]>(() => { const main = lines.find((l) => l.kind === "road" && l.pts.length > 1); return lines.flatMap((l) => { if (l.kind !== "other" || !l.label || l.pick === undefined || l.pts.length < 2) return []; const [lat, lng] = main ? fork(l.pts, main.pts, !follow) : l.pts[l.pts.length >> 1]; return [{ id: `way-${l.pick}`, lat, lng, label: l.label, kind: "way" as const, pick: l.pick }]; }); }, [drawing, follow]); // eslint-disable-line react-hooks/exhaustive-deps -- what another way costs: where it leaves this one, or halfway along it when the whole way is shown
  useEffect(() => { // the buses, and the labels on places
    const m = map.current, ml = lib.current; if (!ready || !m || !ml) return; const t = performance.now(), E = eye.current; const plans = lines.filter((l) => (l.kind === "road" || l.kind === "plan") && l.pts.length > 1), ways = plans.filter((l) => l.kind === "road").map((l) => ({ pts: l.pts, stones: milestones(l.pts) }));
    for (const id of cars.current.keys()) if (!buses.some((x) => x.id === id)) cars.current.delete(id);
    for (const x of buses) {
      const to: LL = [x.lat, x.lng]; const c = cars.current.get(x.id); const way = ways.map((w) => ({ ...w, ...nearest(w.pts, to, 0, w.stones) })).filter((w) => w.off < ON_ROAD).sort((a, b) => a.off - b.off)[0]; // on its road, not beside it
      const goal = way ? along(way.pts, way.m, way.stones) : null, end = goal?.at ?? to, dir = goal?.dir ?? x.dir ?? 0;
      if (!c || far(c.at, end) > 2500) { cars.current.set(x.id, { id: x.id, at: end, dir, want: dir, dim: !!x.dim, a: end, b: end, line: null, stones: [], from: 0, to: 0, t0: t, ms: 1, seen: t }); if (x.id === follow) E.live = false; continue; }
      c.dim = !!x.dim; if (far(c.b, end) < 2) { if (marks !== E.marks) c.seen = t; continue; } const here = way && nearest(way.pts, c.at, 0, way.stones), on = !!here && here.off < ON_ROAD, back = on ? here.m - way.m : 0;
      if (back > 4 && back < TREMBLE) { c.seen = t; continue; } const drive = on && back <= 4;
      Object.assign(c, { a: c.at, b: end, line: drive ? way.pts : null, stones: way?.stones ?? [], from: here?.m ?? 0, to: way?.m ?? 0, t0: t, ms: Math.min(driver ? 2500 : 11_000, Math.max(700, (t - c.seen) * 1.05)), seen: t }); if (!drive) c.want = x.dir ?? (far(c.a, end) > 6 ? dirTo(c.a, end) : c.want);
    }
    E.marks = marks; const all: Pin[] = [...marks, ...tags]; const me = buses.find((x) => x.id === follow) ?? buses[0];
    if (driver && !follow && me) { const p = (away.current ??= { at: [me.lat, me.lng], t }); if (t - p.t > BACK_AFTER.ms && far(p.at, [me.lat, me.lng]) > BACK_AFTER.m) { away.current = null; setChoice(""); } }
    if (turn && me && far([me.lat, me.lng], turn.at) < TURN_AHEAD) all.push({ id: "turn", lat: turn.at[0], lng: turn.at[1], label: turn.text, kind: "turn", side: turn.side, far: turn.far });
    for (const [id, p] of pins.current) if (!all.some((x) => x.id === id)) { p.m.remove(); pins.current.delete(id); E.fresh = true; }
    for (const x of all) {
      const key = JSON.stringify([x.kind, x.label, x.dim, x.n, x.far, x.side]), bus = x.kind === "bus"; let p = pins.current.get(x.id);
      if (!p) { const el = document.createElement("div"); p = { key: "", room: 0, off: false, m: new ml.Marker({ element: el, anchor: "bottom", offset: [0, bus ? (scene.current?.size ?? 100) * -0.56 : 0] }).setLngLat([x.lng, x.lat]).addTo(m) }; pins.current.set(x.id, p); if (bus) el.addEventListener("click", () => setChoice(x.id)); if (x.kind === "way") el.addEventListener("click", (e) => { e.stopPropagation(); now.current.onLine?.(x.pick!); }); }
      if (p.key !== key) { p.key = key; write(p.m.getElement(), x); const room = Math.min(16, Math.ceil(x.label.length * 0.62) + 2); if (p.room !== room) { p.room = room; E.fresh = true; } } if (!bus) { const l = p.m.getLngLat(); if (l.lng !== x.lng || l.lat !== x.lat) { p.m.setLngLat([x.lng, x.lat]); E.fresh = true; } }
    }
    const key = follow || choice === "free" ? "" : `${marks.map((x) => x.id).sort().join()}|${plans.length > 0}`; // everything in sight, again only when there is something new to show
    if (key && key !== E.fitted) {
      const pts = [...marks.map((x) => [x.lng, x.lat] as [number, number]), ...plans.flatMap((w) => w.pts.map(([a, b]) => [b, a] as [number, number]))]; m.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      if (pts.length === 1) m.easeTo({ center: pts[0], zoom: 16.5, pitch: 55 }); else if (pts.length) { const b = new ml.LngLatBounds(pts[0], pts[0]); for (const p of pts) b.extend(p); m.fitBounds(b, { padding: { top: card ? 170 : 90, bottom: 70, left: 64, right: 64 }, pitch: 38, bearing: 0, maxZoom: 16.5, duration: 900 }); }
    }
    E.fitted = key; run.current();
  }, [ready, marks, drawing, turn, follow, choice]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // the big map: the whole screen, or the whole page where a phone doesn't allow that
    if (!big) return; const end = () => { if (!document.fullscreenElement) setBig(false); }; const key = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(false); }; document.addEventListener("fullscreenchange", end); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("fullscreenchange", end); document.removeEventListener("keydown", key); };
  }, [big]);
  const resize = () => { if (big && document.fullscreenElement) void document.exitFullscreen(); else if (!big) void wrap.current?.requestFullscreen?.().catch(() => {}); setBig(!big); };
  const next = follow || (!only && choice === "free") ? "all" : only ? (buses[0]?.id ?? "") : ""; // what the button on the map does
  return <div ref={wrap} className={`b3-wrap${driver ? " b3-driver" : ""}${big ? " b3-big" : ""}`} style={{ height }}>
    <div ref={box} className="b3" role="region" aria-label={label} data-view="3d" data-ready={ready || undefined} data-follow={follow ?? undefined} />
    {card && <div className="b3-card" data-sign={card.sign}><i style={card.sign === "turn" ? { transform: `rotate(${ARROW[card.side ?? ""] ?? 0}deg)` } : undefined} dangerouslySetInnerHTML={{ __html: icon(SIGN[card.sign], 34) }} /><div><b>{card.big}</b><span>{card.text}</span></div>{card.foot && <small>{card.foot}</small>}</div>}
    <button type="button" className="b3-size" aria-pressed={big} aria-label={big ? words.small : words.big} title={big ? words.small : words.big} onClick={resize} dangerouslySetInnerHTML={{ __html: icon(big ? SMALLER : BIGGER, 20) }} />
    {ready && next && <button type="button" className={next === "all" ? "b3-follow" : "b3-follow on"} onClick={() => setChoice(next)}>{next === "all" ? words.whole : words.follow}</button>}
  </div>;
}
