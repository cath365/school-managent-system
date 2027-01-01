"use client";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./bus.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";
import type * as Leaflet from "leaflet";
import { BUS_TOP } from "./bus-icon";
import type { BusMap3D, Three } from "./bus-map-3d";
import { drive, driving, placeOf, seenOf, steer, wayOf, type Car } from "@/lib/bus-move";
import { turnBy } from "@/lib/map3d";

/* The bus map. Where the bus is watched or driven it opens in 3D, from behind the bus (bus-map-3d.tsx); this flat one is a tap away, and is shown when the
   phone can't draw the other. Where a place is chosen it is always this one, with satellite pictures to find the house.
   The street map is OpenFreeMap's (vector, free, no key), drawn with MapLibre; a phone without WebGL, or OpenFreeMap not answering, gets OpenStreetMap's
   pictures instead. Satellite is Esri's (NEXT_PUBLIC_ARCGIS_KEY for a live site, free up to 2 million tiles
   a month). On it: the bus, the way it will go (blue; dotted when it is only a guess), slow
   traffic on it (orange to dark red), other ways (grey, tap to choose), the way it went (green), the pick-up points, the school and where the trip
   started. The bus is kept between updates: it drives along its road to its new place, its nose the way it goes (lib/bus-move.ts). */
export type Mark = { id: string; lat: number; lng: number; label: string; kind: "bus" | "spot" | "stop" | "start" | "school" | "goal"; /** its name always shows, not only when touched */ named?: boolean; /** a stop: the name of its place, shown where there is no room for the child's too */ place?: string; dim?: boolean; n?: number; /** a bus: which way it drives, whether it stands, when it was there, and whether this phone is in it */ dir?: number; still?: boolean; fix?: number; own?: boolean };
export type Line = { pts: [number, number][]; kind: "plan" | "road" | "trail" | "other" | "jam1" | "jam2" | "jam3"; pick?: number; label?: string };
type Point = { lat: number; lng: number };
const svg = (paths: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SCHOOL = svg(`<path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M18 5v16"/><path d="m4 6 7.106-3.79a2 2 0 0 1 1.788 0L20 6"/><path d="m6 11-3.520 2.147a1 1 0 0 0-.48.854V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a1 1 0 0 0-.480-.853L18 11"/><path d="M6 5v16"/><circle cx="12" cy="9" r="2"/>`);
const TICK = svg(`<path d="M20 6 9 17l-5-5"/>`);
const HOME = svg(`<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`);
const FLAG = svg(`<path d="M4 22V4"/><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1"/>`);
const GOAL = svg(`<path d="M12 21.5s-7-6-7-11.500a7 7 0 0 1 14 0c0 5.500-7 11.500-7 11.500z"/><circle cx="12" cy="10" r="2.500"/>`);
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const START: [number, number] = [-13.13, 27.85]; // Zambia, until there is something to show
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const STREET = '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const ARCGIS = process.env.NEXT_PUBLIC_ARCGIS_KEY?.trim();
const esri = (path: string) => (ARCGIS ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${path}/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(ARCGIS)}` : `https://server.arcgisonline.com/ArcGIS/rest/services/${path}/MapServer/tile/{z}/{y}/{x}`);
export type View = "map" | "satellite";
const VIEW_KEY = "bus-map-view", KIND_KEY = "bus-map-3d";
const FIRST_3D = ["planet", "fonts/Noto%20Sans%20Bold/0-255.pbf"].map((x) => `https://tiles.openfreemap.org/${x}`); // the 3D map shows no road before it has these two (see style3d in lib/map3d.ts)
const PIN: Record<Mark["kind"], { size: number; html: (x: Mark) => string }> = {
  bus: { size: 76, html: (x) => `<div class="bm-turn">${BUS_TOP}</div>` }, school: { size: 40, html: () => SCHOOL }, spot: { size: 38, html: () => HOME }, start: { size: 30, html: () => FLAG }, goal: { size: 42, html: () => GOAL }, stop: { size: 28, html: (x) => (x.dim ? TICK : String(x.n ?? "")) },
};
const COLOR: Record<Line["kind"], string> = { plan: "#2f6fed", road: "#2f6fed", trail: "#1f7a4d", other: "#8b95a5", jam1: "#f79009", jam2: "#e5342b", jam3: "#8f1414" };
const UNDER: Line["kind"][] = ["trail", "other", "plan", "road", "jam1", "jam2", "jam3"]; // drawn in this order, the last on top
type Bus = { m: Leaflet.Marker; car: Car; dir: number };
/** The MapLibre layer redraws a frame after a zoom or resize; when the map has closed by then (the page moved on), it would throw. The same steps, only while it's on a map. */
type GlLayer = { _map: Leaflet.Map | null; _glMap: { _actualCanvas: HTMLElement; once: (e: string, f: () => void) => void; jumpTo: (o: { center: Leaflet.LatLng; zoom: number }) => void } | null; _resizeContainer: () => void; _zoomEnd: () => void; _transitionEnd: () => void };
const steady = (layer: Leaflet.Layer, lib: typeof Leaflet) => {
  const g = layer as unknown as GlLayer; const zoomEnd = g._zoomEnd;
  g._zoomEnd = function (this: GlLayer) { if (this._map && this._glMap) zoomEnd.call(this); };
  g._transitionEnd = function (this: GlLayer) {
    lib.Util.requestAnimFrame(() => { const m = this._map, glm = this._glMap; if (!m || !glm) return;
      const zoom = m.getZoom(), center = m.getCenter(), offset = m.latLngToContainerPoint(m.getBounds().getNorthWest());
      this._resizeContainer(); lib.DomUtil.setTransform(glm._actualCanvas, offset, 1); glm.once("moveend", () => this._zoomEnd()); glm.jumpTo({ center, zoom: zoom - 1 }); });
  };
};
const webgl = () => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } };

type Flat = { marks: Mark[]; lines?: Line[]; /** `look`: one more, and the map goes there (a place found by its name). */ pick?: (Point & { label: string; kind?: Mark["kind"]; look?: number }) | null; onPick?: (p: Point) => void; onLine?: (n: number) => void; credit?: boolean; follow?: boolean; onDrag?: () => void; label: string; height?: number; words?: { map: string; satellite: string } };
/** The buttons over a map: which kind of map it is. */
const Kinds = ({ all, now, pick, label }: { all: [string, string][]; now: string; pick: (v: string) => void; label: string }) => <div className="bm-views" role="group" aria-label={label}>{all.map(([v, text]) => <button key={v} type="button" className={v === now ? "on" : ""} aria-pressed={v === now} data-view-button={v} onClick={() => pick(v)}>{text}</button>)}</div>;

/** With `three` the map opens in 3D, unless this phone chose the flat one before. `under`: what belongs to the flat map only, below it. */
export function BusMap({ three, under, ...x }: Flat & { three?: Three; under?: ReactNode }) {
  const [kind, setKind] = useState<"3d" | "map" | null>(null); const [made, setMade] = useState<typeof BusMap3D | null>(null); const [no, setNo] = useState<"" | "now" | "never">(""); const solid = !!three && kind !== "map" && !no;
  useEffect(() => { let flat = false; try { flat = localStorage.getItem(KIND_KEY) === "map"; } catch { /* private window */ } setKind(flat ? "map" : "3d"); }, []);
  useEffect(() => { if (!solid || !kind || made) return; let gone = false; for (const x of FIRST_3D) preload(x, { as: "fetch", crossOrigin: "anonymous" }); import("maplibre-gl").catch(() => {}); // asked for now, not one after the other: that saves seconds on a slow network
    import("./bus-map-3d").then((m) => { if (!gone) setMade(() => m.BusMap3D); }, () => { if (!gone) setNo("now"); }); return () => { gone = true; }; }, [solid, kind, made]); // only where it is shown: it is large
  const choose = (v: string) => { setNo(""); setKind(v === "map" ? "map" : "3d"); try { localStorage.setItem(KIND_KEY, v); } catch { /* private window */ } };
  if (!three) return <FlatMap {...x} />; if (!solid) return <><FlatMap {...x} to3d={no === "never" ? undefined : () => choose("3d")} />{under}</>;
  const Map3D = made, tall = `clamp(${x.height ?? 380}px, 66dvh, 640px)`; // taller than the flat one: it looks far ahead
  return <div className="bm-wrap">{Map3D ? <Map3D {...three} marks={x.marks} lines={x.lines} onLine={x.onLine} credit={x.credit} label={x.label} height={tall} onFail={(never) => setNo(never ? "never" : "now")} /> : <div className="bm-wait" style={{ height: tall }} />}
    {kind && <Kinds all={[["map", x.words?.map ?? "Map"], ["3d", "3D"]]} now="3d" pick={(v) => v === "map" && choose(v)} label={x.label} />}</div>;
}

/** `to3d`: the other map is the 3D one, not satellite pictures. */
function FlatMap({ marks, lines = [], pick, onPick, onLine, credit, follow = false, onDrag, label, height = 380, words, to3d }: Flat & { to3d?: () => void }) {
  const box = useRef<HTMLDivElement>(null); const L = useRef<typeof Leaflet | null>(null); const map = useRef<Leaflet.Map | null>(null); const layer = useRef<Leaflet.LayerGroup | null>(null);
  const tiles = useRef<Record<View, Leaflet.Layer[]> | null>(null); const fitted = useRef(""); const looked = useRef(0); const buses = useRef(new Map<string, Bus>()); const go = useRef<() => void>(() => {}); const [ready, setReady] = useState(false); const [view, setView] = useState<View>("map"); const [base, setBase] = useState<"gl" | "osm">("gl");
  useEffect(() => {
    let gone = false, frame = 0, last = 0; let seen: ResizeObserver | null = null;
    const vectorLib = async () => { const ml = await import("maplibre-gl"); ml.setWorkerUrl(`${location.origin}/maplibre/maplibre-gl-worker.mjs?v=${ml.getVersion()}`); return import("@maplibre/maplibre-gl-leaflet"); }; // the copy scripts/maplibre-worker.mjs puts in public/
    Promise.all([import("leaflet"), webgl() ? vectorLib().catch(() => null) : Promise.resolve(null)]).then(([mod, gl]) => {
      if (gone || !box.current) return; const lib = ((mod as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet; L.current = lib;
      const m = lib.map(box.current, { zoomControl: false }).setView(START, 6); lib.control.zoom({ position: "bottomright" }).addTo(m);
      const osm = () => lib.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
      let street: Leaflet.Layer = osm(); let vector = false;
      if (gl) try { street = gl.maplibreGL({ style: STYLE, attribution: STREET } as never) as unknown as Leaflet.Layer; vector = true; steady(street, lib); } catch { street = osm(); }
      const sat = lib.tileLayer(esri("World_Imagery"), { maxZoom: 19, maxNativeZoom: 18, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }); // past 18, rural pictures are stretched rather than missing
      const names = lib.tileLayer(esri("Reference/World_Boundaries_and_Places"), { maxZoom: 19, maxNativeZoom: 18 });
      tiles.current = { map: [street], satellite: [sat, names] }; setBase(vector ? "gl" : "osm");
      let first: View = "map"; try { if (!to3d && localStorage.getItem(VIEW_KEY) === "satellite") first = "satellite"; } catch { /* private window */ }
      for (const x of tiles.current[first]) x.addTo(m); setView(first);
      if (vector) { // OpenFreeMap not answering: OpenStreetMap's pictures instead
        type GlMap = { on: (e: string, f: () => void) => void };
        let swapped = false; const swap = () => { if (swapped || !tiles.current || gone) return; swapped = true; const on = m.hasLayer(street); if (on) m.removeLayer(street); const o = osm(); tiles.current.map = [o]; if (on) { o.addTo(m); o.bringToBack(); } setBase("osm"); };
        let watched: GlMap | undefined;
        const watch = () => { // the MapLibre map is only made once the street map is shown, so this also runs then
          const glMap = (street as unknown as { getMaplibreMap?: () => GlMap | undefined }).getMaplibreMap?.();
          if (!glMap) { swap(); return; } if (glMap === watched) return; watched = glMap;
          let styled = false; glMap.on("style.load", () => { styled = true; }); glMap.on("load", () => { if (box.current) box.current.dataset.drawn = "1"; }); // drawn: for tests and screenshots // once the style is in, a missing tile or a slow one is no reason to change maps
          glMap.on("error", () => { if (!styled) swap(); }); setTimeout(() => { if (!styled) swap(); }, 20000); // no answer at all
        };
        street.on("add", watch); if (first === "map") watch();
      }
      // the buses drive: a picture as often as the screen shows one, and none while they all stand
      let zooming = false; m.on("zoomstart", () => { zooming = true; box.current?.classList.add("bm-zooming"); }); m.on("zoomend", () => { zooming = false; box.current?.classList.remove("bm-zooming"); go.current(); });
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const step = (now: number) => {
        frame = 0; if (gone || zooming) return; const dt = last ? Math.min(100, now - last) : 16; last = now; let more = false; // while the map zooms, Leaflet moves the marks itself
        for (const b of buses.current.values()) {
          const g = placeOf(b.car, calm ? Infinity : now); b.dir = calm || b.car.put ? g.dir : steer(b.dir, g.dir, dt); if (!calm && (driving(b.car, now) || Math.abs(turnBy(b.dir, g.dir)) > 0.5)) more = true;
          const el = b.m.getElement(); b.m.setLatLng(g.at); if (!el) continue; lib.DomUtil.setPosition(el, m.project(g.at).subtract(m.getPixelOrigin())); // between two dots of the screen too, else a slow bus moves in little jerks
          const top = el.querySelector<HTMLElement>(".bm-turn"); if (top) top.style.transform = `rotate(${b.dir.toFixed(1)}deg)`;
        }
        if (more) go.current(); else last = 0;
      };
      go.current = () => { if (!frame && !gone) frame = requestAnimationFrame(step); };
      layer.current = lib.layerGroup().addTo(m); map.current = m; buses.current.clear(); setReady(true);
      seen = new ResizeObserver(() => m.invalidateSize()); seen.observe(box.current); // a map in a closed section, or a turned phone
    });
    return () => { gone = true; cancelAnimationFrame(frame); seen?.disconnect(); map.current?.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current; if (!ready || !m || !onPick) return;
    const h = (e: Leaflet.LeafletMouseEvent) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }); m.on("click", h); m.getContainer().style.cursor = "crosshair";
    return () => { m.off("click", h); };
  }, [ready, onPick]);
  useEffect(() => { const m = map.current; if (!ready || !m || !onDrag) return; m.on("dragstart", onDrag); return () => { m.off("dragstart", onDrag); }; }, [ready, onDrag]);
  useEffect(() => { // Mapbox asks for its name on a map that shows its roads and traffic
    const c = map.current?.attributionControl; if (!ready || !c || !credit) return; const by = '&copy; <a href="https://www.mapbox.com/about/maps" target="_blank" rel="noreferrer">Mapbox</a>'; c.addAttribution(by); return () => { c.removeAttribution(by); };
  }, [ready, credit]);
  useEffect(() => {
    const lib = L.current, m = map.current, g = layer.current; if (!ready || !lib || !m || !g) return; g.clearLayers();
    const round = { lineCap: "round", lineJoin: "round" } as const;
    for (const kind of UNDER) for (const l of lines) if (l.kind === kind && l.pts.length > 1) {
      const way = kind === "plan" || kind === "road" || kind === "other"; const tap = l.pick !== undefined && !!onLine;
      if (way) lib.polyline(l.pts, { ...round, color: "#ffffff", weight: kind === "plan" ? 9 : 11, opacity: 0.95, interactive: false }).addTo(g);
      const p = lib.polyline(l.pts, { ...round, color: COLOR[kind], weight: kind === "plan" ? 5 : 7, opacity: kind === "trail" ? 0.75 : 1, ...(kind === "plan" && { dashArray: "1 10" }), interactive: false, className: way && kind !== "other" ? "bm-plan" : `bm-${kind}` }).addTo(g);
      if (l.label) p.bindTooltip(esc(l.label), { permanent: true, direction: "center", className: "bm-way-tip" });
      if (tap) { p.options.interactive = true; lib.polyline(l.pts, { weight: 28, opacity: 0, className: "bm-tap" }).on("click", (e) => { lib.DomEvent.stopPropagation(e); onLine!(l.pick!); }).addTo(g); }
    }
    const all: Mark[] = [...marks, ...(pick ? [{ id: "pick", lat: pick.lat, lng: pick.lng, label: pick.label, kind: pick.kind ?? "spot" }] : [])];
    const on = new Set(all.filter((x) => x.kind === "bus").map((x) => x.id)); for (const [id, b] of buses.current) if (!on.has(id)) { b.m.remove(); buses.current.delete(id); }
    const ways = lines.filter((l) => (l.kind === "road" || l.kind === "other") && l.pts.length > 1).sort((a, b) => Number(a.kind === "other") - Number(b.kind === "other")).map((l) => wayOf(l.pts)), t = performance.now(); // the roads a bus may be on
    for (const x of all) { const p = PIN[x.kind]; const was = x.kind === "bus" ? buses.current.get(x.id) : undefined;
      if (was) { // the same bus, further on
        was.car = drive(was.car, seenOf(x), ways, t); const el = was.m.getElement(); el?.querySelector(".bm-bus")?.classList.toggle("bm-dim", !!x.dim); was.m.setTooltipContent(esc(x.label)); go.current(); continue;
      }
      const car = x.kind === "bus" ? drive(null, seenOf(x), ways, t) : null;
      const made = lib.marker(car?.goal ?? [x.lat, x.lng], { keyboard: false, zIndexOffset: x.kind === "bus" ? 1000 : x.kind === "spot" ? 500 : 0, icon: lib.divIcon({ className: "", html: `<div class="bm-pin bm-${x.kind}${x.dim ? " bm-dim" : ""}" data-mark="${x.kind}">${p.html(x)}</div>`, iconSize: [p.size, p.size], iconAnchor: [p.size / 2, p.size / 2] }) })
        .bindTooltip(esc(x.named && x.place ? `${x.n ? `${x.n}. ` : ""}${x.place}` : x.label), { direction: "top", offset: [0, -p.size / 2], permanent: x.kind === "bus" || !!x.named, className: "bm-tip" }).addTo(x.kind === "bus" ? m : g); if (car) { buses.current.set(x.id, { m: made, car, dir: car.nose }); go.current(); } }
    const key = [...all.map((x) => x.id).sort(), lines.some((l) => l.kind === "plan" || l.kind === "road") ? "way" : ""].join(","); // the way is drawn again every minute: no reason to move the map
    const pts = [...all.map((x) => [x.lat, x.lng] as [number, number]), ...lines.filter((l) => l.kind === "plan" || l.kind === "road").flatMap((l) => l.pts)];
    const bus = follow ? all.find((x) => x.kind === "bus") : undefined;
    if (bus) { const near = fitted.current === "follow"; fitted.current = "follow"; const car = buses.current.get(bus.id)?.car, to = car?.goal ?? [bus.lat, bus.lng]; if (!near) m.setView(to, 16); else if (car && driving(car, t)) m.panTo(to, { animate: true, duration: (car.t0 + car.ms - t) / 1000, easeLinearity: 1 }); /* as fast as the bus */ else m.panTo(to); } // close by, the bus in the middle
    else if (pick?.look && pick.look !== looked.current) { looked.current = pick.look; fitted.current = key; m.setView([pick.lat, pick.lng], 16); }
    else if (key && key !== fitted.current && pts.length) { fitted.current = key; const b = lib.latLngBounds(pts); if (pts.length === 1) m.setView(b.getCenter(), Math.max(m.getZoom(), 15)); else m.fitBounds(b.pad(0.2), { maxZoom: 16 }); }
    else for (const x of all) if (x.kind === "bus" && !m.getBounds().contains([x.lat, x.lng])) { m.panTo([x.lat, x.lng]); break; } // keep the bus in sight
  }, [ready, marks, lines, pick, onLine, follow]);
  const show = (v: View) => {
    const m = map.current, all = tiles.current; if (!m || !all || v === view) return;
    for (const x of all[view]) m.removeLayer(x); for (const x of all[v]) { x.addTo(m); (x as Leaflet.TileLayer).bringToBack?.(); } // the marks stay on top
    setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ }
  };
  return <div className="bm-wrap">
    <div ref={box} className="bm" style={{ height }} role="region" aria-label={label} data-ready={ready || undefined} data-view={view} data-base={base} />
    {ready && <Kinds all={[["map", words?.map ?? "Map"], to3d ? ["3d", "3D"] : ["satellite", words?.satellite ?? "Satellite"]]} now={view} pick={(v) => (v === "3d" ? to3d?.() : show(v as View))} label={label} />}
  </div>;
}
