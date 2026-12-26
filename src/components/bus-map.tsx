"use client";
import "leaflet/dist/leaflet.css";
import "./bus.css";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";

/* A map of OpenStreetMap, with buses, pick-up points and the way the bus went. Leaflet runs only in the browser. */
export type Mark = { id: string; lat: number; lng: number; label: string; kind: "bus" | "spot"; dim?: boolean };
type Point = { lat: number; lng: number };
const svg = (paths: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BUS = svg(`<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>`);
const HOME = svg(`<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`);
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const START: [number, number] = [-13.13, 27.85]; // Zambia, until there is something to show

export function BusMap({ marks, trail, pick, onPick, label, height = 380 }: { marks: Mark[]; trail?: [number, number][] | null; pick?: (Point & { label: string }) | null; onPick?: (p: Point) => void; label: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null); const L = useRef<typeof Leaflet | null>(null); const map = useRef<Leaflet.Map | null>(null); const layer = useRef<Leaflet.LayerGroup | null>(null);
  const fitted = useRef(""); const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false; let seen: ResizeObserver | null = null;
    import("leaflet").then((mod) => {
      if (gone || !box.current) return; const lib = ((mod as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet; L.current = lib;
      const m = lib.map(box.current).setView(START, 6);
      lib.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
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
    if (trail && trail.length > 1) lib.polyline(trail, { color: "#1f7a4d", weight: 4, opacity: 0.5 }).addTo(g);
    const all: Mark[] = [...marks, ...(pick ? [{ id: "pick", lat: pick.lat, lng: pick.lng, label: pick.label, kind: "spot" as const }] : [])];
    for (const x of all) lib.marker([x.lat, x.lng], { keyboard: false, zIndexOffset: x.kind === "bus" ? 1000 : 0, icon: lib.divIcon({ className: "", html: `<div class="bm-pin bm-${x.kind}${x.dim ? " bm-dim" : ""}">${x.kind === "bus" ? BUS : HOME}</div>`, iconSize: [36, 36], iconAnchor: [18, 18] }) })
      .bindTooltip(esc(x.label), { direction: "top", offset: [0, -18], permanent: x.kind === "bus" }).addTo(g);
    const key = all.map((x) => x.id).sort().join(",");
    if (key && key !== fitted.current) { fitted.current = key; const b = lib.latLngBounds(all.map((x) => [x.lat, x.lng] as [number, number])); if (all.length === 1) m.setView(b.getCenter(), Math.max(m.getZoom(), 15)); else m.fitBounds(b.pad(0.25), { maxZoom: 16 }); }
    else for (const x of all) if (x.kind === "bus" && !m.getBounds().contains([x.lat, x.lng])) { m.panTo([x.lat, x.lng]); break; } // keep the bus in sight
  }, [ready, marks, trail, pick]);
  return <div ref={box} className="bm" style={{ height }} role="region" aria-label={label} data-ready={ready || undefined} />;
}
