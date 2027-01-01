"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BusMap, type Line, type Mark } from "./bus-map";
import { GuideBar, chooseBefore, useGuide } from "./bus-guide";
import { PlaceSearch, type Place } from "./place-search";
import { WayCards, against, ahead, km, wayLines, words3d, type Choice } from "./bus";
import { keepWay, whyThis } from "@/lib/bus-guide";
import { facing, metres } from "@/lib/bus";
import { track, type Track } from "@/lib/bus-move";

/* Find the way: from here, or from any place, to a place typed by its name. The roads with their minutes, the names on the map, and the voice that guides
   there. It is not a trip: no position is sent, nothing is saved, and parents see nothing of it. */
type W = Record<string, string>; type Pos = { lat: number; lng: number; accuracy: number };
const EVERY = 2 * 60_000; const THERE = 45, AT_END = 30; // the ways are asked again this often; metres: arrived, near the place itself or at the end of the way
const spot = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export function BusGo({ school, mapbox, w, voice }: { school: Place | null; mapbox: boolean; w: W; voice: { lang: string; w: W } }) {
  const [from, setFrom] = useState<Place | null>(null); const [to, setTo] = useState<Place | null>(null); // from null: where the phone is
  const [pos, setPos] = useState<Pos | null>(null); const [nose, setNose] = useState<Track & { fix: number }>(); const dir = nose?.dir ?? null; const [gps, setGps] = useState<"wait" | "ok" | "no">("wait"); const now = useRef<Pos | null>(null), turned = useRef<Track | null>(null), facingNow = useRef<number | null>(null); facingNow.current = dir;
  const [near, setNear] = useState(""); const [run, setRun] = useState(0); const [going, setGoing] = useState(false); const [there, setThere] = useState(""); const drive = useRef(false); drive.current = going; const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!navigator.geolocation) { setGps("no"); return; }
    const id = navigator.geolocation.watchPosition((g) => { const p = { lat: g.coords.latitude, lng: g.coords.longitude, accuracy: Math.round(g.coords.accuracy) }; now.current = p; setPos(p); setGps("ok"); turned.current = track(turned.current, { ...p, speed: g.coords.speed, heading: g.coords.heading }); setNose({ ...turned.current, fix: g.timestamp }); },
      (e) => setGps((x) => (e.code === 1 ? "no" : x)), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  useEffect(() => { // the screen stays on while the voice guides
    if (!going) return; let lock: { release: () => Promise<void> } | null = null, over = false; const wake = async () => { try { if (document.visibilityState !== "visible") return; const l = (await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen")) ?? null; if (over) void l?.release().catch(() => {}); else lock = l; } catch { /* not every phone */ } };
    void wake(); document.addEventListener("visibilitychange", wake); return () => { over = true; document.removeEventListener("visibilitychange", wake); lock?.release().catch(() => {}); };
  }, [going]);
  const nameAt = useCallback(async (p: { lat: number; lng: number }) => { try { const r = await fetch(`/app/bus/find?lat=${p.lat.toFixed(5)}&lng=${p.lng.toFixed(5)}`, { cache: "no-store" }); return r.ok ? (((await r.json()) as { name?: string | null }).name ?? "") : ""; } catch { return ""; } }, []);
  const found = !!pos; useEffect(() => { let stop = false; if (found && now.current) void nameAt(now.current).then((x) => { if (!stop) setNear(x); }); return () => { stop = true; }; }, [found, nameAt]);

  // The ways, for these two places
  const key = to && (from || found) ? `${from ? spot(from) : "here"}|${spot(to)}` : ""; const [got, setGot] = useState<{ key: string; ways: Choice[]; road: boolean } | null>(null); const [pick, setPick] = useState(0); const last = useRef({ got, pick }); last.current = { got, pick }; const askNow = useRef<() => void>(() => {});
  useEffect(() => {
    setPick(0); if (!key || !to) return; let stop = false, busy = false;
    const ask = async () => {
      const a = from ?? now.current; if (!a || busy || document.visibilityState !== "visible") return; busy = true; const d = from || !drive.current ? null : facingNow.current;
      try { const r = await fetch(`/app/bus/road?from=${spot(a)}&to=${spot(to)}${d === null ? "" : `&dir=${d}`}`, { cache: "no-store" }); if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); const j = (await r.json()) as { ways: Choice[]; road: boolean }; if (stop) return;
        const was = last.current; const old = was.got?.key === key && was.got.road ? was.got : null; if (!j.road && old) return; if (old && was.pick) setPick(keepWay(old.ways[was.pick] ?? null, j.ways, true).pick); setGot({ key, ...j }); // no answer just now: the last ways stay
      } catch { if (!stop) setGot((x) => (x?.key === key ? x : { key, ways: [], road: false })); } finally { busy = false; }
    };
    askNow.current = () => void ask(); void ask(); const id = setInterval(ask, EVERY); return () => { stop = true; clearInterval(id); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- the key holds both places
  const live = got?.key === key && key ? got : null; const ways = live?.ways.length ? live.ways : null; const v = voice.w;
  const reroute = useCallback(() => askNow.current(), []); const guide = useGuide({ stop: `${key}#${run}`, title: v.goingTo.replace("{name}", to?.name ?? ""), list: going && live?.road ? ways : null, pos, spoken: v, lang: voice.lang, reroute });
  const chosen = going ? guide.chosen : Math.min(pick, (ways?.length ?? 1) - 1); const way = ways?.[chosen] ?? null; const choose = useCallback((i: number) => (drive.current ? guide.choose(i) : setPick(i)), [guide.choose]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = () => { if (!way) return; chooseBefore(way); guide.wake(); setThere(""); setRun((n) => n + 1); setGoing(true); setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); };
  const end = guide.turn?.turn.type === "arrive" && guide.turn.to <= AT_END; const tell = guide.tell;
  useEffect(() => { if (!going || !to || !pos || pos.accuracy > 80 || !(end || metres(pos, to) < THERE)) return; tell(v.arrived.replace("{name}", to.name)); setThere(to.name); setGoing(false); }, [going, to, pos, end, tell, v]);

  const goTo = useCallback((p: Place) => { setTo(p); setThere(""); }, []); const both = useCallback((a: Place, b: Place) => { setFrom(a); setTo(b); setThere(""); }, []);
  const onPick = useCallback((p: { lat: number; lng: number }) => { const x: Place = { name: w.onMap, kind: "other", area: "", ...p }; goTo(x); void nameAt(p).then((name) => { if (name) setTo((y) => (y === x ? { ...x, name } : y)); }); }, [goTo, nameAt, w]);
  const swap = () => { if (!to) return; const back = from ?? (pos ? { name: near || w.onMap, kind: "other" as const, area: "", lat: pos.lat, lng: pos.lng } : null); setFrom(to); setTo(back); };
  const [follow, setFollow] = useState(true); const letGo = useCallback(() => setFollow(false), []);
  const marks = useMemo<Mark[]>(() => [
    ...(going && pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: "bus" as const, dir: dir ?? facing([], way?.line), still: nose?.still, fix: nose?.fix, own: true, label: w.here }] : from ? [{ id: `from-${spot(from)}`, lat: from.lat, lng: from.lng, kind: "start" as const, label: from.name, named: true }] : pos ? [{ id: "from", lat: pos.lat, lng: pos.lng, kind: "start" as const, label: near ? near.split(", ")[0] : w.here, named: true }] : []),
    ...(to ? [{ id: `to-${spot(to)}`, lat: to.lat, lng: to.lng, kind: "goal" as const, label: to.name, named: true }] : [])], [going, pos, dir, way, from, to, near, w]);
  const lines = useMemo<Line[]>(() => (!way ? [] : [...ways!.flatMap((x, i) => (i === chosen ? [] : [{ pts: x.line, kind: "other" as const, pick: i, label: against(x.legs[0] - way.legs[0], w) }])), ...wayLines({ ...way, road: !!live?.road })]), [ways, way, chosen, live, w]);
  const min = way ? Math.max(1, Math.round(way.legs[0] / 60)) : 0; const clock = () => { const d = new Date(Date.now() + min * 60_000); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":"); };
  const three = going ? { driver: true, words: words3d(w), ...ahead(way, guide.turn, to?.name ?? "", null, w) } : { words: words3d(w), card: way && to ? { sign: "flag" as const, big: `${min} ${w.min}`, text: to.name, foot: way.dists ? km(way.dists[0]) : undefined } : null };
  const here: Place & { here: boolean } = { name: w.myPlace, kind: "other", area: "", lat: 0, lng: 0, here: true }; const extra = school ? [school] : [];
  return <div className="stack" id="bus-go" data-going={going || undefined}>
    {!going && <section className="card go-ask"><div className="go-boxes">
      <PlaceSearch id="go-from" label={from || !pos ? w.from : `${w.from}: ${w.myPlace}`} near={pos} value={from ? from.name : pos ? near || w.myPlace : ""} extra={[here, ...extra]} w={w} onPick={(p) => setFrom((p as { here?: boolean }).here ? null : p)} onClear={() => setFrom(null)} both={both} />
      <PlaceSearch id="go-to" label={w.whereTo} near={from ?? pos} value={to?.name ?? ""} extra={extra} w={w} onPick={goTo} onClear={() => setTo(null)} both={both} /></div>
      <button type="button" className="go-swap" aria-label={w.swap} title={w.swap} onClick={swap} disabled={!to}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4v15M4 15l4 4 4-4M16 20V5M12 9l4-4 4 4" /></svg></button>
      {!to && <p className="small muted">{w.notListed}</p>}{!from && !pos && <p className="note" id="go-gps">{gps === "no" ? w.needPlace : w.finding}</p>}</section>}
    {there && <p className="note good" id="go-there"><b>{w.there}</b> {there}</p>}
    <div ref={panel} className="stack go-panel">
      {to && !!key && !live && <p className="small muted" id="go-busy">{w.looking}</p>}
      {to && live && <section className="bus-next" id="go-way"><div><h2 data-to={to.name}>{(going ? w.going : w.bestWay).replace("{name}", to.name)}</h2>{to.area && <span className="small muted">{to.area}</span>}</div>
        {live.road && way ? <>
          {going ? <GuideBar guide={guide} why={whyThis(ways!, chosen, w)} w={w} /> : <p style={{ margin: 0 }} id="go-why"><b>{whyThis(ways!, chosen, w)}</b> {!from && w.arrive.replace("{time}", clock())}</p>}
          {going && guide.faster && <div className="bus-faster"><span><b>{w.fasterNow}</b> {whyThis(ways!, 0, w)}</span><button type="button" className="btn primary" onClick={() => guide.choose(0)}>{w.takeIt}</button></div>}
          <WayCards ways={ways!} chosen={chosen} choose={choose} w={w} id="go-ways" /></> : <p className="note" style={{ margin: 0 }} id="go-guess">{w.noWay}{way && ` ${min} ${w.min}`}</p>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          {going ? <button type="button" className="btn danger" id="go-stop" onClick={() => { setGoing(false); }}>{w.stopWay}</button> : live.road && (from ? pos && <><span className="small">{w.guideFromHere}</span><button type="button" className="btn" id="go-here" onClick={() => setFrom(null)}>{w.fromHere}</button></> : <button type="button" className="btn primary big" id="go-start" onClick={start}>{w.startWay}</button>)}
          <a className="btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1${from ? `&origin=${spot(from)}` : ""}&destination=${spot(to)}&travelmode=driving`}>{w.gmaps}</a></div>
      </section>}
      <BusMap marks={marks} lines={lines} follow={going && follow} onDrag={letGo} onPick={going ? undefined : onPick} onLine={choose} credit={mapbox && !!live?.road} label={w.map} height={440} words={{ map: w.mapView, satellite: w.satellite }} three={three}
        under={going && <div><button type="button" className="btn slim" aria-pressed={follow} onClick={() => setFollow(!follow)}>{follow ? w.wholeWay : w.follow}</button></div>} />
      {going && <p className="small muted">{w.signs}</p>}
    </div>
  </div>;
}
