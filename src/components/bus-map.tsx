"use client";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./bus.css";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";

/* The bus map. The street map is OpenFreeMap's (vector, free, no key), drawn with MapLibre; a phone without WebGL, or OpenFreeMap not
   answering, gets OpenStreetMap's pictures instead. Satellite is Esri's (NEXT_PUBLIC_ARCGIS_KEY for a live site, free up to 2 million tiles
   a month). On it: the bus, the way it will go (dotted), the way it went (solid), the pick-up points and where the trip started. */
export type Mark = { id: string; lat: number; lng: number; label: string; kind: "bus" | "spot" | "stop" | "start"; dim?: boolean; n?: number };
export type Line = { pts: [number, number][]; kind: "plan" | "trail" };
type Point = { lat: number; lng: number };
const svg = (paths: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BUS = svg(`<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>`);
const HOME = svg(`<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`);
const FLAG = svg(`<path d="M4 22V4"/><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1"/>`);
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const START: [number, number] = [-13.13, 27.85]; // Zambia, until there is something to show
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const STREET = '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const ARCGIS = process.env.NEXT_PUBLIC_ARCGIS_KEY?.trim();
const esri = (path: string) => (ARCGIS ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${path}/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(ARCGIS)}` : `https://server.arcgisonline.com/ArcGIS/rest/services/${path}/MapServer/tile/{z}/{y}/{x}`);
export type View = "map" | "satellite";
const VIEW_KEY = "bus-map-view";
const PIN: Record<Mark["kind"], { size: number; html: (x: Mark) => string }> = {
  bus: { size: 46, html: () => BUS }, spot: { size: 38, html: () => HOME }, start: { size: 30, html: () => FLAG }, stop: { size: 28, html: (x) => String(x.n ?? "") },
};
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

export function BusMap({ marks, lines = [], pick, onPick, label, height = 380, words }: { marks: Mark[]; lines?: Line[]; pick?: (Point & { label: string; kind?: Mark["kind"] }) | null; onPick?: (p: Point) => void; label: string; height?: number; words?: { map: string; satellite: string } }) {
  const box = useRef<HTMLDivElement>(null); const L = useRef<typeof Leaflet | null>(null); const map = useRef<Leaflet.Map | null>(null); const layer = useRef<Leaflet.LayerGroup | null>(null);
  const tiles = useRef<Record<View, Leaflet.Layer[]> | null>(null); const fitted = useRef(""); const [ready, setReady] = useState(false); const [view, setView] = useState<View>("map"); const [base, setBase] = useState<"gl" | "osm">("gl");
  useEffect(() => {
    let gone = false; let seen: ResizeObserver | null = null;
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
      let first: View = "map"; try { if (localStorage.getItem(VIEW_KEY) === "satellite") first = "satellite"; } catch { /* private window */ }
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
      layer.current = lib.layerGroup().addTo(m); map.current = m; setReady(true);
      seen = new ResizeObserver(() => m.invalidateSize()); seen.observe(box.current); // a map in a closed section, or a turned phone
    });
    return () => { gone = true; seen?.disconnect(); map.current?.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current; if (!ready || !m || !onPick) return;
    const h = (e: Leaflet.LeafletMouseEvent) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }); m.on("click", h); m.getContainer().style.cursor = "crosshair";
    return () => { m.off("click", h); };
  }, [ready, onPick]);
  useEffect(() => {
    const lib = L.current, m = map.current, g = layer.current; if (!ready || !lib || !m || !g) return; g.clearLayers();
    for (const l of lines) if (l.pts.length > 1) {
      if (l.kind === "plan") { lib.polyline(l.pts, { color: "#ffffff", weight: 9, opacity: 0.9, lineCap: "round", interactive: false }).addTo(g); lib.polyline(l.pts, { color: "#3867d6", weight: 5, opacity: 0.9, dashArray: "1 10", lineCap: "round", interactive: false, className: "bm-plan" }).addTo(g); }
      else lib.polyline(l.pts, { color: "#1f7a4d", weight: 6, opacity: 0.85, lineCap: "round", lineJoin: "round", interactive: false, className: "bm-trail" }).addTo(g);
    }
    const all: Mark[] = [...marks, ...(pick ? [{ id: "pick", lat: pick.lat, lng: pick.lng, label: pick.label, kind: pick.kind ?? "spot" }] : [])];
    for (const x of all) { const p = PIN[x.kind];
      lib.marker([x.lat, x.lng], { keyboard: false, zIndexOffset: x.kind === "bus" ? 1000 : x.kind === "spot" ? 500 : 0, icon: lib.divIcon({ className: "", html: `<div class="bm-pin bm-${x.kind}${x.dim ? " bm-dim" : ""}" data-mark="${x.kind}">${p.html(x)}</div>`, iconSize: [p.size, p.size], iconAnchor: [p.size / 2, p.size / 2] }) })
        .bindTooltip(esc(x.label), { direction: "top", offset: [0, -p.size / 2], permanent: x.kind === "bus", className: "bm-tip" }).addTo(g); }
    const key = [...all.map((x) => x.id).sort(), ...lines.filter((l) => l.kind === "plan").map((l) => l.pts.length)].join(",");
    const pts = [...all.map((x) => [x.lat, x.lng] as [number, number]), ...lines.filter((l) => l.kind === "plan").flatMap((l) => l.pts)];
    if (key && key !== fitted.current && pts.length) { fitted.current = key; const b = lib.latLngBounds(pts); if (pts.length === 1) m.setView(b.getCenter(), Math.max(m.getZoom(), 15)); else m.fitBounds(b.pad(0.2), { maxZoom: 16 }); }
    else for (const x of all) if (x.kind === "bus" && !m.getBounds().contains([x.lat, x.lng])) { m.panTo([x.lat, x.lng]); break; } // keep the bus in sight
  }, [ready, marks, lines, pick]);
  const show = (v: View) => {
    const m = map.current, all = tiles.current; if (!m || !all || v === view) return;
    for (const x of all[view]) m.removeLayer(x); for (const x of all[v]) { x.addTo(m); (x as Leaflet.TileLayer).bringToBack?.(); } // the marks stay on top
    setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ }
  };
  return <div className="bm-wrap">
    <div ref={box} className="bm" style={{ height }} role="region" aria-label={label} data-ready={ready || undefined} data-view={view} data-base={base} />
    {ready && <div className="bm-views" role="group" aria-label={label}>{(["map", "satellite"] as const).map((v) => <button key={v} type="button" className={v === view ? "on" : ""} aria-pressed={v === view} data-view-button={v} onClick={() => show(v)}>{(words ?? { map: "Map", satellite: "Satellite" })[v]}</button>)}</div>}
  </div>;
}
