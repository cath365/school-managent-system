"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActionForm, Submit } from "./client";
import { BusMap, type Mark } from "./bus-map";
import type { FormState } from "@/lib/core";

/* Where is the bus (BusWatch), the driver's phone sharing it (BusDriver), and a pick-up point chosen on the map (SpotPicker). lib/bus.ts */
type Action = (p: FormState, f: FormData) => Promise<FormState>;
type W = Record<string, string>;
export type Live = {
  now: number;
  trips: { id: string; routeId: string; route: string; plate: string | null; kind: string; driver: string; lat: number | null; lng: number | null; speed: number | null; at: number | null; stale: boolean; trail: [number, number][] }[];
  spots: { id: string; child: string; routeId: string; lat: number | null; lng: number | null; metres: number | null; minutes: number | null }[];
};
const ago = (now: number, at: number | null, w: W) => { if (!at) return w.waiting; const s = Math.max(0, Math.round((now - at) / 1000)); return s < 45 ? w.justNow : `${Math.round(s / 60)} ${w.minAgo}`; };
const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

/** The buses this person may watch, asked again every 10 seconds while the page is in sight. */
export function BusWatch({ first, w }: { first: Live; w: W }) {
  const [live, setLive] = useState(first); const [off, setOff] = useState(false);
  useEffect(() => {
    let stop = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await fetch("/app/bus/live", { cache: "no-store" }); if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); const j = (await r.json()) as Live; if (!stop) { setLive(j); setOff(false); } } catch { if (!stop) setOff(true); }
    };
    const id = setInterval(ask, 10_000); document.addEventListener("visibilitychange", ask);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", ask); };
  }, []);
  const marks: Mark[] = [
    ...live.trips.flatMap((x) => (x.lat !== null && x.lng !== null ? [{ id: x.id, lat: x.lat, lng: x.lng, kind: "bus" as const, dim: x.stale, label: x.plate ? `${x.route} · ${x.plate}` : x.route }] : [])),
    ...live.spots.flatMap((x) => (x.lat !== null && x.lng !== null ? [{ id: x.id, lat: x.lat, lng: x.lng, kind: "spot" as const, label: `${x.child}: ${w.spot}` }] : [])),
  ];
  return <div className="stack" id="bus-watch">
    {off && <p className="note bad">{w.offline}</p>}
    {!live.trips.length ? <p className="note" id="bus-none">{w.none}</p> : <div className="bus-trips">{live.trips.map((x) => <div key={x.id} className="card bus-trip" data-trip={x.id}>
      <b>{x.route}</b>{x.plate && <span className="muted">{x.plate}</span>}<span className="badge">{w[x.kind] ?? x.kind}</span><span className="small muted">{w.driver}: {x.driver}</span>
      <span className={x.stale ? "small bad" : "small muted"}>{x.lat === null ? w.waiting : `${w.seen} ${ago(live.now, x.at, w)}`}</span></div>)}</div>}
    {!!live.spots.length && <div className="stack-s" id="bus-spots">{live.spots.map((x) => { const on = live.trips.some((y) => y.routeId === x.routeId && y.lat !== null);
      return <p key={x.id} className={x.lat === null ? "small muted" : "bus-big"} data-spot={x.id}><b>{x.child}</b>: {x.lat === null ? w.noSpot : !on ? w.notOn : x.metres !== null && x.minutes !== null ? `${w.about} ${x.minutes} ${w.minutes} (${km(x.metres)})` : w.waiting}</p>; })}</div>}
    {(marks.length > 0 || live.trips.length > 0) && <BusMap marks={marks} trail={live.trips.length === 1 ? live.trips[0].trail : null} label={w.map} />}
  </div>;
}

type Pos = { lat: number; lng: number; accuracy: number; speed: number | null };
/** The driver's phone: sends where it is every 10 seconds while the trip is on, and keeps the screen awake. */
export function BusDriver({ trip, riders, w, end, save }: { trip: { id: string; route: string; kind: string }; riders: { id: string; name: string; stop: string | null; lat: number | null; lng: number | null }[]; w: W; end: Action; save: Action }) {
  const [pos, setPos] = useState<Pos | null>(null); const [state, setState] = useState<"wait" | "ok" | "denied" | "none" | "net" | "ended">("wait"); const [sent, setSent] = useState(0); const [told, setTold] = useState(0);
  const last = useRef<{ at: number; p: Pos } | null>(null); const now = useRef<Pos | null>(null);
  useEffect(() => {
    if (!navigator.geolocation) { setState("none"); return; }
    const id = navigator.geolocation.watchPosition((g) => { const p = { lat: g.coords.latitude, lng: g.coords.longitude, accuracy: Math.round(g.coords.accuracy), speed: g.coords.speed }; now.current = p; setPos(p); },
      (e) => setState(e.code === 1 ? "denied" : "wait"), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    let lock: { release: () => Promise<void> } | null = null; const wake = async () => { try { if (document.visibilityState === "visible") lock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null; } catch { /* not every phone */ } };
    wake(); document.addEventListener("visibilitychange", wake);
    const send = async () => {
      const p = now.current; if (!p) return; const l = last.current; const moved = l ? Math.hypot((p.lat - l.p.lat) * 111_000, (p.lng - l.p.lng) * 111_000 * Math.cos((p.lat * Math.PI) / 180)) : Infinity;
      if (l && Date.now() - l.at < 10_000) return; if (l && moved < 10 && Date.now() - l.at < 30_000) return;
      try {
        const r = await fetch("/app/bus/ping", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trip: trip.id, ...p }) }); const j = await r.json();
        if (j.ended) { setState("ended"); return; } if (!j.ok) throw new Error(); last.current = { at: Date.now(), p }; setSent((n) => n + 1); setTold((n) => n + (j.told ?? 0)); setState("ok");
      } catch { setState((x) => (x === "ended" ? x : "net")); }
    };
    const tick = setInterval(send, 3000);
    return () => { navigator.geolocation.clearWatch(id); clearInterval(tick); document.removeEventListener("visibilitychange", wake); lock?.release().catch(() => {}); };
  }, [trip.id]);
  const marks: Mark[] = [...(pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: "bus" as const, label: w.here }] : []), ...riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, kind: "spot" as const, label: r.name }] : []))];
  const note = { wait: ["note", w.finding], ok: ["note good", `${w.sharing} ${sent ? `${w.sent} ${sent}` : ""}${told ? ` · ${w.told} ${told}` : ""}`], denied: ["note bad", w.denied], none: ["note bad", w.noGps], net: ["note bad", w.noNet], ended: ["note", w.ended] }[state];
  return <div className="stack" id="bus-drive">
    <p className={note[0]} id="drive-state" data-state={state}>{note[1]}</p>
    <p className="small muted">{w.keepOpen}{pos && ` ${w.accuracy} ${pos.accuracy} m.`}</p>
    <BusMap marks={marks} label={w.map} height={320} />
    <ActionForm action={end} confirm={w.endSure}><input type="hidden" name="trip" value={trip.id} /><div><Submit className="btn danger">{w.end}</Submit></div></ActionForm>
    <section className="card stack-s"><h2>{w.riders} ({riders.length})</h2><p className="small muted">{w.ridersHint}</p>
      <div className="bus-riders">{riders.map((r) => <div key={r.id} className="bus-rider" data-rider={r.id}><span><b>{r.name}</b>{r.stop && <span className="muted"> · {r.stop}</span>}<br /><span className="small muted">{r.lat === null ? w.noSpotYet : w.spotSet}</span></span>
        <ActionForm action={save} className="row" confirm={r.lat !== null ? w.moveSure : undefined}><input type="hidden" name="place" value={r.id} /><input type="hidden" name="lat" value={pos?.lat ?? ""} /><input type="hidden" name="lng" value={pos?.lng ?? ""} />{pos && <Submit className="btn slim">{w.saveHere}</Submit>}</ActionForm></div>)}</div></section>
  </div>;
}

/** One child's pick-up point: tap the map, or take where the phone is now. */
export function SpotPicker({ place, name, lat, lng, others = [], w, save }: { place: string; name: string; lat: number | null; lng: number | null; others?: Mark[]; w: W; save: Action }) {
  const [pick, setPick] = useState(lat !== null && lng !== null ? { lat, lng } : null); const [gps, setGps] = useState("");
  const onPick = useCallback((p: { lat: number; lng: number }) => setPick(p), []);
  const here = () => { if (!navigator.geolocation) return setGps(w.noGps); setGps(w.finding); navigator.geolocation.getCurrentPosition((g) => { setPick({ lat: g.coords.latitude, lng: g.coords.longitude }); setGps(""); }, () => setGps(w.denied), { enableHighAccuracy: true, timeout: 20000 }); };
  return <div className="stack-s" data-picker={place}>
    <p className="small muted">{w.tap}</p>
    <BusMap marks={others} pick={pick && { ...pick, label: `${name}: ${w.spot}` }} onPick={onPick} label={`${w.map}: ${name}`} height={300} />
    <div className="row" style={{ flexWrap: "wrap" }}>
      <button type="button" className="btn slim" onClick={here}>{w.useHere}</button>{gps && <span className="small muted">{gps}</span>}
      <ActionForm action={save} className="row"><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value={pick?.lat ?? ""} /><input type="hidden" name="lng" value={pick?.lng ?? ""} />{pick && <Submit className="btn primary slim">{w.save}</Submit>}</ActionForm>
      {lat !== null && <ActionForm action={save} className="row" confirm={w.removeSure}><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value="" /><input type="hidden" name="lng" value="" /><Submit className="btn slim">{w.remove}</Submit></ActionForm>}
    </div>
  </div>;
}
