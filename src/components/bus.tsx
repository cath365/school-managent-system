"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, Submit } from "./client";
import { BusMap, type Line, type Mark } from "./bus-map";
import type { FormState } from "@/lib/core";

/* Where is the bus (BusWatch), the driver's phone sharing it (BusDriver), and a pick-up point chosen on the map (SpotPicker). lib/bus.ts */
type Action = (p: FormState, f: FormData) => Promise<FormState>;
type W = Record<string, string>;
export type Live = {
  now: number;
  trips: { id: string; routeId: string; route: string; plate: string | null; kind: string; source: string; driver: string; plan: { line: [number, number][]; road: boolean; start: [number, number] | null; stops: { id: string; n: number; at: [number, number]; name: string }[] } | null; lat: number | null; lng: number | null; speed: number | null; at: number | null; stale: boolean; trail: [number, number][] }[];
  spots: { id: string; child: string; routeId: string; lat: number | null; lng: number | null; road: boolean; stop: { n: number; of: number } | null; metres: number | null; minutes: number | null }[];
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
    ...live.trips.flatMap((x) => [...(x.plan?.start ? [{ id: `start-${x.id}`, lat: x.plan.start[0], lng: x.plan.start[1], kind: "start" as const, label: w.start }] : []),
      ...(x.plan?.stops ?? []).map((p) => ({ id: `stop-${p.id}`, lat: p.at[0], lng: p.at[1], kind: "stop" as const, n: p.n, label: `${p.n}. ${p.name}` }))]),
  ];
  const lines: Line[] = live.trips.flatMap((x) => [...(x.plan ? [{ pts: x.plan.line, kind: "plan" as const }] : []), { pts: x.trail, kind: "trail" as const }]);
  return <div className="stack" id="bus-watch">
    {off && <p className="note bad">{w.offline}</p>}
    {!live.trips.length ? <p className="note" id="bus-none">{w.none}</p> : <div className="bus-trips">{live.trips.map((x) => <div key={x.id} className="card bus-trip" data-trip={x.id}>
      <b>{x.route}</b>{x.plate && <span className="muted">{x.plate}</span>}<span className="badge">{w[x.kind] ?? x.kind}</span>{x.source === "tracker" && <span className="badge good" data-source="tracker">{w.tracker}</span>}<span className="small muted">{w.driver}: {x.driver}</span>
      <span className={x.stale ? "small bad" : "small muted"}>{x.lat === null ? w.waiting : `${w.seen} ${ago(live.now, x.at, w)}`}</span></div>)}</div>}
    {!!live.spots.length && <div className="stack-s" id="bus-spots">{live.spots.map((x) => { const on = live.trips.some((y) => y.routeId === x.routeId && y.lat !== null);
      const eta = x.lat !== null && on && x.metres !== null && x.minutes !== null;
      return <div key={x.id} className={eta ? "bus-eta" : ""} data-spot={x.id}>{eta && <span className="big" aria-hidden="true">{x.minutes}<small>{w.min}</small></span>}
        <p className={x.lat === null ? "small muted" : "bus-big"} style={{ margin: 0 }}><b>{x.child}</b>: {x.lat === null ? w.noSpot : !on ? w.notOn : eta ? `${w.about} ${x.minutes} ${w.minutes} (${km(x.metres!)}${x.road ? ` ${w.byRoad}` : ""})` : w.waiting}
          {eta && x.stop && <><br /><span className="small muted">{w.stopOf.replace("{n}", String(x.stop.n)).replace("{of}", String(x.stop.of))}</span></>}</p></div>; })}</div>}
    {(marks.length > 0 || live.trips.length > 0) && <><BusMap marks={marks} lines={lines} label={w.map} words={{ map: w.mapView, satellite: w.satellite }} />
      {live.trips.length > 0 && <p className="bm-legend"><span><i />{w.went}</span>{live.trips.some((x) => x.plan) && <span><i className="bm-key-plan" />{w.willGo}</span>}</p>}</>}
  </div>;
}

type Pos = { lat: number; lng: number; accuracy: number; speed: number | null };
/** The driver's phone: sends where it is every 10 seconds while the trip is on, and keeps the screen awake. */
export function BusDriver({ trip, riders, w, end, save }: { trip: { id: string; route: string; kind: string; plan: { line: [number, number][]; start: [number, number] | null; order: string[] } | null }; riders: { id: string; name: string; stop: string | null; lat: number | null; lng: number | null }[]; w: W; end: Action; save: Action }) {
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
  const n = new Map((trip.plan?.order ?? []).map((id, i) => [id, i + 1])); const list = [...riders].sort((a, b) => (n.get(a.id) ?? 999) - (n.get(b.id) ?? 999));
  const marks: Mark[] = [...(pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: "bus" as const, label: w.here }] : []), ...(trip.plan?.start ? [{ id: "start", lat: trip.plan.start[0], lng: trip.plan.start[1], kind: "start" as const, label: w.start }] : []),
    ...riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [n.has(r.id) ? { id: r.id, lat: r.lat, lng: r.lng, kind: "stop" as const, n: n.get(r.id), label: `${n.get(r.id)}. ${r.name}` } : { id: r.id, lat: r.lat, lng: r.lng, kind: "spot" as const, label: r.name }] : []))];
  const lines: Line[] = trip.plan ? [{ pts: trip.plan.line, kind: "plan" }] : [];
  const note = { wait: ["note", w.finding], ok: ["note good", `${w.sharing} ${sent ? `${w.sent} ${sent}` : ""}${told ? ` · ${w.told} ${told}` : ""}`], denied: ["note bad", w.denied], none: ["note bad", w.noGps], net: ["note bad", w.noNet], ended: ["note", w.ended] }[state];
  return <div className="stack" id="bus-drive">
    <p className={note[0]} id="drive-state" data-state={state}>{note[1]}</p>
    <p className="small muted">{w.keepOpen}{pos && ` ${w.accuracy} ${pos.accuracy} m.`}</p>
    <BusMap marks={marks} lines={lines} label={w.map} height={320} words={{ map: w.mapView, satellite: w.satellite }} />
    <ActionForm action={end} confirm={w.endSure}><input type="hidden" name="trip" value={trip.id} /><div><Submit className="btn danger">{w.end}</Submit></div></ActionForm>
    <section className="card stack-s"><h2>{w.riders} ({riders.length})</h2><p className="small muted">{w.ridersHint}</p>
      <div className="bus-riders">{list.map((r) => <div key={r.id} className="bus-rider" data-rider={r.id}><span>{n.has(r.id) && <span className="bus-n" data-n={n.get(r.id)}>{n.get(r.id)}</span>}<b>{r.name}</b>{r.stop && <span className="muted"> · {r.stop}</span>}<br /><span className="small muted">{r.lat === null ? w.noSpotYet : w.spotSet}</span></span>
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
    <BusMap marks={others} pick={pick && { ...pick, label: `${name}: ${w.spot}` }} onPick={onPick} label={`${w.map}: ${name}`} height={300} words={{ map: w.mapView, satellite: w.satellite }} />
    <div className="row" style={{ flexWrap: "wrap" }}>
      <button type="button" className="btn slim" onClick={here}>{w.useHere}</button>{gps && <span className="small muted">{gps}</span>}
      <ActionForm action={save} className="row"><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value={pick?.lat ?? ""} /><input type="hidden" name="lng" value={pick?.lng ?? ""} />{pick && <Submit className="btn primary slim">{w.save}</Submit>}</ActionForm>
      {lat !== null && <ActionForm action={save} className="row" confirm={w.removeSure}><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value="" /><input type="hidden" name="lng" value="" /><Submit className="btn slim">{w.remove}</Submit></ActionForm>}
    </div>
  </div>;
}

/** Starting a trip: the route, morning or afternoon, and where the trip starts (tap the map, or where this phone is). The route keeps it for next time. */
export function TripStart({ routes, kinds, kind, w, start }: { routes: { id: string; label: string; start: [number, number] | null; stops: { id: string; lat: number; lng: number; name: string }[] }[]; kinds: [string, string][]; kind: string; w: W; start: Action }) {
  const [route, setRoute] = useState(routes[0]?.id ?? ""); const chosen = routes.find((r) => r.id === route); const saved = chosen?.start ?? null;
  const stops = useMemo<Mark[]>(() => (chosen?.stops ?? []).map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, kind: "spot", dim: true })), [chosen]); // the pick-up points, so the map opens on the route
  const [pick, setPick] = useState<{ lat: number; lng: number } | null>(null); const [gps, setGps] = useState(""); const at = pick ?? (saved ? { lat: saved[0], lng: saved[1] } : null);
  const onPick = useCallback((p: { lat: number; lng: number }) => setPick(p), []);
  const here = () => { if (!navigator.geolocation) return setGps(w.noGps); setGps(w.finding); navigator.geolocation.getCurrentPosition((g) => { setPick({ lat: g.coords.latitude, lng: g.coords.longitude }); setGps(""); }, () => setGps(w.denied), { enableHighAccuracy: true, timeout: 20000 }); };
  return <section className="card"><ActionForm action={start}>
    <div className="fields"><div><label htmlFor="trip-route">{w.route}</label><select id="trip-route" name="route" value={route} onChange={(e) => { setRoute(e.target.value); setPick(null); }} required>{routes.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></div></div>
    <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, flexWrap: "wrap" }}><legend className="label">{w.trip}</legend>{kinds.map(([k, v]) => <label key={k} className="check"><input type="radio" name="kind" value={k} defaultChecked={k === kind} /> {v}</label>)}</fieldset>
    <div className="stack-s" id="trip-start"><span className="label">{w.startHere}</span><p className="small muted" style={{ margin: 0 }}>{w.startHint}</p>
      <BusMap marks={stops} pick={at && { ...at, label: w.start, kind: "start" }} onPick={onPick} label={w.startHere} height={260} words={{ map: w.mapView, satellite: w.satellite }} />
      <div className="row" style={{ flexWrap: "wrap" }}><button type="button" className="btn slim" onClick={here}>{w.useHere}</button>{gps && <span className="small muted">{gps}</span>}<span className="small muted" id="trip-start-state">{at ? (pick ? w.startNew : w.startSaved) : w.startNone}</span></div>
      <input type="hidden" name="lat" value={pick?.lat ?? ""} /><input type="hidden" name="lng" value={pick?.lng ?? ""} /></div>
    <p className="small muted">{w.toldOnStart}</p>
    <div><Submit className="btn primary big">{w.startTrip}</Submit></div></ActionForm></section>;
}
