"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, Submit } from "./client";
import { BusMap, type Line, type Mark } from "./bus-map";
import { BusSide } from "./bus-icon";
import { GuideBar, useGuide } from "./bus-guide";
import { PreviewCards, usePreview } from "./bus-preview";
import { PlaceSearch } from "./place-search";
import type { Guess } from "@/lib/places";
import { nice, whyThis, type Followed, type Turn } from "@/lib/bus-guide";
import { left, turnAt } from "@/lib/map3d";
import type { Card, Turn3D } from "./bus-map-3d";
import { bearing, facing, lineAfter, metres, stands } from "@/lib/bus";
import { track, type Track } from "@/lib/bus-move";
import type { Jam } from "@/db/schema";
import type { FormState } from "@/lib/core";

/* Where is the bus (BusWatch), the driver's phone sharing it (BusDriver), and a pick-up point chosen on the map (SpotPicker). lib/bus.ts */
type Action = (p: FormState, f: FormData) => Promise<FormState>;
type W = Record<string, string>;
export type Live = {
  now: number; mapbox: boolean;
  trips: { id: string; routeId: string; route: string; plate: string | null; kind: string; source: string; driver: string; plan: { line: [number, number][]; road: boolean; jams: Jam[] | null; start: [number, number] | null; end: [number, number] | null; stops: { id: string; n: number; at: [number, number]; done: boolean; name: string; place: string }[] } | null; lat: number | null; lng: number | null; speed: number | null; at: number | null; stale: boolean; trail: [number, number][] }[];
  spots: { id: string; passed: boolean; child: string; place: string; routeId: string; lat: number | null; lng: number | null; road: boolean; stop: { n: number; of: number } | null; metres: number | null; minutes: number | null }[];
};
const ago = (now: number, at: number | null, w: W) => { if (!at) return w.waiting; const s = Math.max(0, Math.round((now - at) / 1000)); return s < 45 ? w.justNow : `${Math.round(s / 60)} ${w.minAgo}`; };
export const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

/** The lines of a way: the road in blue with its slow parts over it, or dots when it is only straight lines. `from`: leave out what is before this point of the line. */
export const wayLines = (x: { line: [number, number][]; road: boolean; jams?: Jam[] | null }, from = 0): Line[] => [{ pts: x.line.slice(from), kind: x.road ? "road" : "plan" },
  ...(x.jams ?? []).flatMap(([l, a, b]) => (b > from ? [{ pts: x.line.slice(Math.max(a, from), b + 1), kind: `jam${l}` as "jam1" }] : []))];
/** How bad the traffic is on a way: 0 light, 1 some, 2 heavy; by how much of the way is slow. */
const trafficOf = (x: { line: [number, number][]; jams?: Jam[] | null }) => {
  if (!x.jams) return null; const p = (i: number) => ({ lat: x.line[i][0], lng: x.line[i][1] }); let all = 0, slow = 0, bad = 0; const level = new Array<number>(x.line.length).fill(0); for (const [l, a, b] of x.jams) level.fill(l, a, b);
  for (let i = 0; i < x.line.length - 1; i++) { const m = metres(p(i), p(i + 1)); all += m; if (level[i]) slow += m; if (level[i] > 1) bad += m; }
  return !all ? 0 : bad / all > 0.2 ? 2 : slow / all > 0.2 ? 1 : 0;
};
export const words3d = (w: W) => ({ follow: w.follow, whole: w.wholeWay, big: w.bigMap, small: w.smallMap });
/** On the driver's 3D map: the next turn, and what is left of the way to the next stop with the time the bus gets there. Without turns, only the stop. */
export function ahead(way: Choice | null, next: { turn: Turn; to: number } | null, goal: string, minutes: number | null | undefined, w: W): { card: Card | null; turn: Turn3D | null } {
  const min = (s: number) => Math.max(1, Math.round(s / 60)); if (!goal) return { card: null, turn: null };
  if (!way?.guide || !next) { const m = way ? min(way.legs[0]) : minutes; return { card: { sign: "flag", big: m ? `${m} ${w.min}` : goal, text: m ? goal : "", foot: way?.dists ? km(way.dists[0]) : undefined }, turn: null }; }
  const { turn, to } = next, rest = left(way, turn.at, to), at = new Date(Date.now() + rest.s * 1000), clock = [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":"); const here = turn.type === "arrive";
  return { card: { sign: here ? "flag" : /round|rotary/.test(turn.type) ? "round" : "turn", side: turn.side, big: nice(to), text: here ? goal : turn.text, foot: `${km(rest.m)} · ${min(rest.s)} ${w.min} · ${clock}` },
    turn: here ? null : { at: turnAt(way, turn.at), text: turn.road || turn.text, far: nice(to), side: turn.side } };
}
function Legend({ w, went, road, plan, traffic }: { w: W; went?: boolean; road?: boolean; plan?: boolean; traffic?: boolean }) {
  return <p className="bm-legend">{went && <span><i />{w.went}</span>}{plan && <span><i className={road ? "bm-key-road" : "bm-key-plan"} />{w.willGo}</span>}{traffic && <><span><i className="bm-key-1" />{w.slow}</span><span><i className="bm-key-2" />{w.heavy}</span><span><i className="bm-key-3" />{w.standing}</span></>}</p>;
}

const NAMES = 6; // on the flat map: with more stops than this, only the next one keeps its name on it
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
    ...live.trips.flatMap((x) => (x.lat !== null && x.lng !== null ? [{ id: x.id, lat: x.lat, lng: x.lng, kind: "bus" as const, dir: facing(x.trail, x.plan?.line), still: stands(x.speed), fix: x.at ?? undefined, dim: x.stale, label: x.plate ? `${x.route} · ${x.plate}` : x.route }] : [])),
    ...live.spots.flatMap((x) => (x.lat !== null && x.lng !== null ? [{ id: x.id, lat: x.lat, lng: x.lng, kind: "spot" as const, label: `${x.child}: ${x.place || w.spot}` }] : [])),
    ...live.trips.flatMap((x) => [...(x.plan?.start ? [{ id: `start-${x.id}`, lat: x.plan.start[0], lng: x.plan.start[1], kind: "start" as const, label: w.start }] : []), ...(x.plan?.end ? [{ id: `end-${x.id}`, lat: x.plan.end[0], lng: x.plan.end[1], kind: "school" as const, label: w.school }] : []),
      ...(x.plan?.stops ?? []).map((p) => ({ id: `stop-${p.id}`, lat: p.at[0], lng: p.at[1], kind: "stop" as const, n: p.n, dim: p.done, place: p.place, named: !p.done && x.plan!.stops.length <= NAMES, label: `${p.n}. ${p.name}` }))]),
  ];
  const lines: Line[] = live.trips.flatMap((x) => [...(x.plan ? wayLines(x.plan) : []), { pts: x.trail, kind: "trail" as const }]);
  const soon = live.spots.filter((x) => x.lat !== null && !x.passed && x.metres !== null && x.minutes !== null && live.trips.some((y) => y.routeId === x.routeId && y.lat !== null)).sort((a, b) => a.minutes! - b.minutes!)[0]; // the child the bus reaches first
  const card: Card | null = soon ? { sign: "home", big: `${soon.minutes} ${w.min}`, text: `${soon.child}: ${soon.place || w.spot}`, foot: `${km(soon.metres!)}${soon.road ? ` ${w.byRoad}` : ""}` } : null;
  return <div className="stack" id="bus-watch">
    {off && <p className="note bad">{w.offline}</p>}
    {!live.trips.length ? <p className="note" id="bus-none">{w.none}</p> : <div className="bus-trips">{live.trips.map((x) => <div key={x.id} className="card bus-trip" data-trip={x.id}>
      <BusSide /><b>{x.route}</b>{x.plate && <span className="muted">{x.plate}</span>}<span className="badge">{w[x.kind] ?? x.kind}</span>{x.source === "tracker" && <span className="badge good" data-source="tracker">{w.tracker}</span>}<span className="small muted">{w.driver}: {x.driver}</span>
      <span className={x.stale ? "small bad" : "small muted"}>{x.lat === null ? w.waiting : `${w.seen} ${ago(live.now, x.at, w)}`}</span></div>)}</div>}
    {!!live.spots.length && <div className="stack-s" id="bus-spots">{live.spots.map((x) => { const on = live.trips.some((y) => y.routeId === x.routeId && y.lat !== null);
      const eta = x.lat !== null && on && !x.passed && x.metres !== null && x.minutes !== null;
      return <div key={x.id} className={eta ? "bus-eta" : ""} data-spot={x.id}>{eta && <span className="big" aria-hidden="true">{x.minutes}<small>{w.min}</small></span>}
        <p className={x.lat === null ? "small muted" : "bus-big"} style={{ margin: 0 }}><b>{x.child}</b>{x.place && <span className="muted" data-place-of={x.id}> ({x.place})</span>}: {x.lat === null ? w.noSpot : !on ? w.notOn : x.passed ? w.passed : eta ? `${w.about} ${x.minutes} ${w.minutes} (${km(x.metres!)}${x.road ? ` ${w.byRoad}` : ""})` : w.waiting}
          {eta && x.stop && <><br /><span className="small muted">{w.stopOf.replace("{n}", String(x.stop.n)).replace("{of}", String(x.stop.of))}</span></>}</p></div>; })}</div>}
    {(marks.length > 0 || live.trips.length > 0) && <><BusMap marks={marks} lines={lines} label={w.map} height={440} credit={live.mapbox && live.trips.some((x) => x.plan?.road)} words={{ map: w.mapView, satellite: w.satellite }} three={{ card, words: words3d(w) }} />
      {live.trips.length > 0 && <Legend w={w} went plan={live.trips.some((x) => x.plan)} road={live.trips.some((x) => x.plan?.road)} traffic={live.trips.some((x) => x.plan?.jams)} />}</>}
  </div>;
}

type Pos = { lat: number; lng: number; accuracy: number; speed: number | null };
/** What a grey way costs against the one followed: "+3 min", "-2 min". */
export const against = (s: number, w: W) => { const m = Math.round(s / 60); return m ? `${m > 0 ? "+" : "-"}${Math.abs(m)} ${w.min}` : w.sameMin; };
type DrivePlan = { line: [number, number][]; road: boolean; jams: Jam[] | null; start: [number, number] | null; end: [number, number] | null; order: string[]; done: string[] };
export type Choice = Followed & { dists?: number[]; jams?: Jam[] };
type Best = { plan: DrivePlan | null; next: { id: string; lat: number; lng: number } | null; ways: Choice[] | null; minutes: Record<string, number | null>; service: string | null };
const WAYS_EVERY = 2 * 60_000; // the ways to the next stop are compared again this often, and at every new stop
/** The best way now, asked every 30 seconds: the way through the stops that are left, past the traffic, and the ways to the next stop. */
function useBest(trip: string, key: string, on: boolean, where: () => { lat: number; lng: number; dir: number | null } | null) {
  const askNow = useRef<() => void>(() => {}); const place = useRef(where); place.current = where;
  const [best, setBest] = useState<Best | null>(null); const [ways, setWays] = useState<{ stop: string; list: Choice[] } | null>(null); const last = useRef({ stop: "", at: 0 });
  useEffect(() => {
    if (!on) return; let stop = false; let busy = false;
    const here = () => { const p = place.current(); return p ? `&lat=${p.lat}&lng=${p.lng}${p.dir === null ? "" : `&dir=${p.dir}`}` : ""; };
    const ask = async (): Promise<void> => {
      if (busy || document.visibilityState !== "visible") return; busy = true; let more = false;
      try {
        const choices = Date.now() - last.current.at > WAYS_EVERY; const r = await fetch(`/app/bus/way?trip=${trip}${choices ? `&choices=1${here()}` : ""}`, { cache: "no-store" }); if (!r.ok) return; const j = (await r.json()) as Best & { gone?: boolean }; if (stop || j.gone) return;
        setBest(j); const id = j.next?.id ?? "";
        if (j.ways) { last.current = { stop: id, at: Date.now() }; setWays({ stop: id, list: j.ways }); } else if (id !== last.current.stop) { last.current.at = 0; more = true; } // a new next stop: its ways, now
      } catch { /* no internet just now: the last way stays */ } finally { busy = false; if (more && !stop) void ask(); }
    };
    askNow.current = () => { last.current.at = 0; void ask(); };
    last.current.at = 0; void ask(); const id = setInterval(ask, 30_000); document.addEventListener("visibilitychange", ask);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", ask); };
  }, [trip, key, on]);
  const again = useCallback(() => askNow.current(), []); return { best, again, ways: ways && ways.stop === best?.next?.id ? ways.list : null };
}
/** The ways to choose from: minutes, distance, road and traffic. */
export function WayCards({ ways, chosen, choose, w, id }: { ways: Choice[]; chosen: number; choose: (i: number) => void; w: W; id: string }) {
  return <div className="bus-ways" id={id}>{ways.map((x, i) => { const tr = trafficOf(x); const late = Math.round((x.late ?? 0) / 60); return <button key={i} type="button" className={i === chosen ? "bus-way on" : "bus-way"} aria-pressed={i === chosen} data-way={i} onClick={() => choose(i)}>
    <span className="small">{x.own ? w.ownRoad : i === 0 ? w.fastest : w.otherWay}</span><b>{Math.max(1, Math.round(x.legs[0] / 60))} {w.min}{x.dists && <small> · {km(x.dists[0])}</small>}</b>
    {x.via && <small>{w.via} {x.via}</small>}{tr !== null && <small className={`bus-t bus-t${tr}`}>{w[`traffic${tr}`]}</small>}{late >= 1 && <small>+{late} {w.min} {w.usual}</small>}</button>; })}</div>;
}
/** The driver's phone: sends where it is every 10 seconds while the trip is on, keeps the screen awake, and shows the best way to go. */
export function BusDriver({ trip, riders, w, end, save, stopDone, again, first, voice, slow }: { first: Action; slow: { lat: number; lng: number; s: number }[]; voice: { lang: string; w: W }; trip: { id: string; route: string; kind: string; plan: DrivePlan | null }; /** place: the name of the pick-up point, say: the same for the voice, guess: where a written name may be on the map */ riders: { id: string; name: string; place: string; say: string; guess: Guess | null; lat: number | null; lng: number | null }[]; w: W; end: Action; save: Action; stopDone: Action; again: Action }) {
  const [pos, setPos] = useState<Pos | null>(null); const [state, setState] = useState<"wait" | "ok" | "denied" | "none" | "net" | "ended">("wait"); const [sent, setSent] = useState(0); const [told, setTold] = useState(0);
  const last = useRef<{ at: number; p: Pos } | null>(null); const now = useRef<Pos | null>(null); const [nose, setNose] = useState<Track & { fix: number }>(); const dir = nose?.dir ?? null; const turned = useRef<Track | null>(null);
  useEffect(() => {
    if (!navigator.geolocation) { setState("none"); return; }
    const id = navigator.geolocation.watchPosition((g) => { const p = { lat: g.coords.latitude, lng: g.coords.longitude, accuracy: Math.round(g.coords.accuracy), speed: g.coords.speed }; now.current = p; setPos(p);
      turned.current = track(turned.current, { ...p, heading: g.coords.heading }); setNose({ ...turned.current, fix: g.timestamp }); }, // which way the bus faces: only once it has really moved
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
  const dirNow = useRef<number | null>(null); dirNow.current = dir; const [follow, setFollow] = useState(true); const letGo = useCallback(() => setFollow(false), []);
  const { best, ways, again: reroute } = useBest(trip.id, `${trip.plan?.order.join()}|${trip.plan?.done.join()}`, !!trip.plan && state !== "ended", () => now.current && { lat: now.current.lat, lng: now.current.lng, dir: dirNow.current }); const plan = best?.plan ?? trip.plan; const done = new Set(plan?.done ?? []);
  const next = best ? best.next : null; const name = new Map(riders.map((r) => [r.id, r.name])); const v = voice.w; const nextRider = riders.find((r) => r.id === next?.id);
  const title = !next ? "" : next.id === "school" ? v.nowSchool : next.id === "home" ? v.nowHome : (nextRider?.say ? v.nextStopAt.replace("{place}", nextRider.say) : v.nextStop).replace("{name}", name.get(next.id) ?? "");
  const guide = useGuide({ stop: next?.id ?? "", title, list: ways, pos, spoken: v, lang: voice.lang, reroute }); const chosen = guide.chosen, setChosen = guide.choose; const way = ways?.[chosen] ?? null; const last2 = next?.id === "school" || next?.id === "home";
  // Places that were slow on most past trips at this time: the nearest one ahead is shown, and said once when it comes close.
  const slowNext = pos && dir !== null ? slow.map((x) => ({ ...x, m: metres(pos, x) })).filter((x) => x.m < 3000 && x.m > 60 && Math.abs(((bearing(pos, x) - dir + 540) % 360) - 180) < 60).sort((a, b) => a.m - b.m)[0] ?? null : null; const slowMin = slowNext ? String(Math.max(1, Math.round(slowNext.s / 60))) : "";
  const slowSaid = useRef(new Set<string>()); const sayAt = slowNext && slowNext.m < 500 ? `${slowNext.lat},${slowNext.lng}` : ""; const tell = guide.tell; useEffect(() => { if (!sayAt || slowSaid.current.has(sayAt)) return; slowSaid.current.add(sayAt); tell(v.slowAhead.replace("{n}", slowMin).replace(/\b1 minutes\b/, "1 minute")); }, [sayAt, slowMin, tell, v]);
  const n = new Map((plan?.order ?? []).map((id, i) => [id, i + 1])); const list = [...riders].sort((a, b) => (n.get(a.id) ?? 999) - (n.get(b.id) ?? 999));
  const soonId = best || state === "ended" ? undefined : plan?.order.find((id) => !done.has(id)); const soon = riders.find((r) => r.id === soonId && r.lat !== null); // the roads are still being asked for, which can take seconds: who is next, and where, is known already
  const marks: Mark[] = [...(pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: "bus" as const, dir: dir ?? facing([], plan?.line), still: nose?.still, fix: nose?.fix, own: true, label: w.here }] : []), ...(plan?.start ? [{ id: "start", lat: plan.start[0], lng: plan.start[1], kind: "start" as const, label: w.start }] : []), ...(plan?.end ? [{ id: "end", lat: plan.end[0], lng: plan.end[1], kind: "school" as const, label: w.school }] : []),
    ...riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [n.has(r.id) ? { id: r.id, lat: r.lat, lng: r.lng, kind: "stop" as const, n: n.get(r.id), dim: done.has(r.id), place: r.place, named: !done.has(r.id) && (n.size <= NAMES || r.id === next?.id), label: `${n.get(r.id)}. ${withPlace(r)}` } : { id: r.id, lat: r.lat, lng: r.lng, kind: "spot" as const, label: withPlace(r) }] : []))];
  // With ways to choose from, the chosen one is drawn to the next stop, the others in grey, and the rest of the plan after it.
  const lines: Line[] = !plan ? [] : way && next ? [...ways!.flatMap((x, i) => (i === chosen ? [] : [{ pts: x.line, kind: "other" as const, pick: i, label: against(x.legs[0] - way.legs[0], w) }])), ...wayLines({ ...way, road: true }), ...(last2 ? [] : wayLines(plan, lineAfter(plan.line, next)))] : wayLines(plan);
  const three = { driver: true, words: words3d(w), ...ahead(way, guide.turn, !next ? "" : next.id === "school" ? w.school : next.id === "home" ? w.home : `${n.get(next.id)}. ${nextRider ? withPlace(nextRider) : ""}`, next && best?.minutes[next.id], w) };
  const note = { wait: ["note", w.finding], ok: ["note good", `${w.sharing} ${sent ? `${w.sent} ${sent}` : ""}${told ? ` · ${w.told} ${told}` : ""}`], denied: ["note bad", w.denied], none: ["note bad", w.noGps], net: ["note bad", w.noNet], ended: ["note", w.ended] }[state];
  return <div className="stack" id="bus-drive">
    <p className={note[0]} id="drive-state" data-state={state}>{note[1]}</p>
    <p className="small muted">{w.keepOpen}{pos && ` ${w.accuracy} ${pos.accuracy} m.`}</p>
    {soon && <section className="bus-next" id="bus-soon">
      <div><span className="small muted">{w.next}</span><h2>{`${n.get(soon.id)}. ${soon.name}`}</h2>{soon.place && <b>{soon.place}</b>}</div>
      <p className="small muted" style={{ margin: 0 }}>{w.looking}</p>
      <div className="row"><a className="btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${soon.lat},${soon.lng}&travelmode=driving&dir_action=navigate`}>{w.gmaps}</a></div>
    </section>}
    {plan && best && <section className="bus-next" id="bus-next">
      {!next ? <p style={{ margin: 0 }}><b>{w.allDone}</b></p> : <>
        <div><span className="small muted">{next.id === "school" ? w.toSchool : next.id === "home" ? w.toHome : w.next}</span><h2 data-next={next.id}>{next.id === "school" ? w.school : next.id === "home" ? w.home : `${n.get(next.id)}. ${name.get(next.id) ?? ""}`}</h2>{nextRider?.place && <b id="bus-next-stop">{nextRider.place}</b>}</div>
        {!!ways?.length && <GuideBar guide={guide} why={whyThis(ways, chosen, w)} w={w} />}
        {slowNext && <p className="small" style={{ margin: 0 }} id="bus-slow"><b>{w.slowIn.replace("{km}", km(Math.round(slowNext.m / 50) * 50)).replace("{n}", slowMin).replace(/\b1 minutes\b/, "1 minute")}</b></p>}
        {guide.faster && ways && <div className="bus-faster" id="bus-faster"><span><b>{w.fasterNow}</b> {whyThis(ways, 0, w)}</span><button type="button" className="btn primary" onClick={() => setChosen(0)}>{w.takeIt}</button></div>}
        {!!ways?.length && <WayCards ways={ways} chosen={chosen} choose={setChosen} w={w} id="bus-ways" />}
        {!best.service && <p className="small muted" style={{ margin: 0 }}>{w.noRoads}</p>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <a className="btn primary" id="bus-gmaps" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${next.lat},${next.lng}&travelmode=driving&dir_action=navigate`}>{w.gmaps}</a>
          {next.id !== "home" && <ActionForm action={stopDone} className="row"><input type="hidden" name="trip" value={trip.id} /><input type="hidden" name="stop" value={next.id} /><Submit className="btn">{next.id === "school" ? w.schoolDone : w.stopDone}</Submit></ActionForm>}</div>
        <p className="small muted" style={{ margin: 0 }}>{w.gmapsHint}</p></>}
    </section>}
    <BusMap marks={marks} lines={lines} follow={follow && !!ways?.length} onDrag={letGo} onLine={setChosen} credit={best?.service === "mapbox"} label={w.map} height={440} words={{ map: w.mapView, satellite: w.satellite }} three={three}
      under={!!ways?.length && <div><button type="button" className="btn slim" id="bus-follow" aria-pressed={follow} onClick={() => setFollow(!follow)}>{follow ? w.wholeWay : w.follow}</button></div>} />
    <Legend w={w} plan={!!plan} road={plan?.road} traffic={!!plan?.jams || !!way?.jams} /><p className="small muted">{w.signs}</p>
    {plan && plan.order.length - done.size > 1 && <ActionForm action={again} className="row"><input type="hidden" name="trip" value={trip.id} /><Submit className="btn">{w.again}</Submit></ActionForm>}
    <ActionForm action={end} confirm={w.endSure}><input type="hidden" name="trip" value={trip.id} /><div><Submit className="btn danger">{w.end}</Submit></div></ActionForm>
    <section className="card stack-s"><h2>{w.riders} ({riders.length})</h2><p className="small muted">{w.ridersHint}</p>
      <div className="bus-riders">{list.map((r) => <div key={r.id} className={done.has(r.id) ? "bus-rider done" : "bus-rider"} data-rider={r.id}><span>{n.has(r.id) && <span className="bus-n" data-n={n.get(r.id)}>{n.get(r.id)}</span>}<b>{r.name}</b>{r.place && <span data-place-of={r.id}> · {r.place}</span>}<br /><span className="small muted">{r.lat === null ? w.noSpotYet : done.has(r.id) ? w.done : best?.minutes[r.id] ? `${best.minutes[r.id]} ${w.min}` : w.spotSet}</span></span>
        {r.lat !== null && !done.has(r.id) && next && next.id !== r.id && <ActionForm action={first} className="row"><input type="hidden" name="trip" value={trip.id} /><input type="hidden" name="stop" value={r.id} /><Submit className="btn slim">{w.goNext}</Submit></ActionForm>}
        {r.lat === null && <AddPlace trip={trip.id} rider={r} near={pos} w={w} save={save} />}
        {done.has(r.id) && <ActionForm action={stopDone} className="row"><input type="hidden" name="trip" value={trip.id} /><input type="hidden" name="stop" value={r.id} /><input type="hidden" name="undo" value="1" /><Submit className="btn slim">{w.stopUndo}</Submit></ActionForm>}
        <ActionForm action={save} className="row" confirm={r.lat !== null ? w.moveSure : undefined}><input type="hidden" name="place" value={r.id} /><input type="hidden" name="lat" value={pos?.lat ?? ""} /><input type="hidden" name="lng" value={pos?.lng ?? ""} />{pos && <Submit className="btn slim">{w.saveHere}</Submit>}</ActionForm></div>)}</div></section>
  </div>;
}

const withPlace = (r: { name: string; place: string }) => (r.place ? `${r.name} · ${r.place}` : r.name);
/** A child without a place on the map, while the bus is on the road: found by its name, and on the way from then on. */
function AddPlace({ trip, rider, near, w, save }: { trip: string; rider: { id: string; place: string; guess: Guess | null }; near: Pos | null; w: W; save: Action }) {
  const g = rider.guess; const [p, setP] = useState<{ name: string; area: string; lat: number; lng: number } | null>(g);
  return <div className="bus-add" data-add={rider.id}><PlaceSearch id={`add-${rider.id}`} hidden label={w.findPlace} value={p?.name ?? ""} near={near} w={w} onPick={setP} onClear={() => setP(null)} />
    {p && <ActionForm action={save} className="row"><input type="hidden" name="place" value={rider.id} /><input type="hidden" name="trip" value={trip} /><input type="hidden" name="lat" value={p.lat} /><input type="hidden" name="lng" value={p.lng} />{p !== g && <input type="hidden" name="name" value={p.name} />}<Submit className="btn slim">{w.putOnWay}</Submit>{p.area && p.area !== p.name && <span className="small muted">{p.area}</span>}</ActionForm>}</div>;
}

/** One child's pick-up point: tap the map, or take where the phone is now. */
export function SpotPicker({ place, name, lat, lng, others = [], pin = "spot", w, save }: { pin?: Mark["kind"]; place: string; name: string; lat: number | null; lng: number | null; others?: Mark[]; w: W; save: Action }) {
  const [pick, setPick] = useState(lat !== null && lng !== null ? { lat, lng } : null); const [gps, setGps] = useState("");
  const [named, setNamed] = useState({ text: "", n: 0 }); const onPick = useCallback((p: { lat: number; lng: number }) => { setPick(p); setNamed((x) => ({ ...x, text: "" })); }, []);
  const here = () => { if (!navigator.geolocation) return setGps(w.noGps); setGps(w.finding); navigator.geolocation.getCurrentPosition((g) => { onPick({ lat: g.coords.latitude, lng: g.coords.longitude }); setGps(""); }, () => setGps(w.denied), { enableHighAccuracy: true, timeout: 20000 }); };
  return <div className="stack-s" data-picker={place}>
    <PlaceSearch id={`find-${place}`} label={w.findPlace} value={named.text} near={pick ?? others[0] ?? null} w={w} onPick={(p) => { setPick({ lat: p.lat, lng: p.lng }); setNamed((x) => ({ text: p.name, n: x.n + 1 })); }} />
    <p className="small muted">{w.tap}</p>
    <BusMap marks={others} pick={pick && { ...pick, kind: pin, look: named.n, label: pin === "school" ? name : `${name}: ${w.spot}` }} onPick={onPick} label={`${w.map}: ${name}`} height={300} words={{ map: w.mapView, satellite: w.satellite }} />
    <div className="row" style={{ flexWrap: "wrap" }}>
      <button type="button" className="btn slim" onClick={here}>{w.useHere}</button>{gps && <span className="small muted">{gps}</span>}
      <ActionForm action={save} className="row"><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value={pick?.lat ?? ""} /><input type="hidden" name="lng" value={pick?.lng ?? ""} /><input type="hidden" name="name" value={named.text} />{pick && <Submit className="btn primary slim">{w.save}</Submit>}</ActionForm>
      {lat !== null && <ActionForm action={save} className="row" confirm={w.removeSure}><input type="hidden" name="place" value={place} /><input type="hidden" name="lat" value="" /><input type="hidden" name="lng" value="" /><Submit className="btn slim">{w.remove}</Submit></ActionForm>}
    </div>
  </div>;
}

/** Starting a trip: the route, morning or afternoon, and where the trip starts (tap the map, or where this phone is). The route keeps it for next time. */
export function TripStart({ routes, kinds, kind: first, school = null, w, start }: { school?: [number, number] | null; routes: { id: string; label: string; start: [number, number] | null; stops: { id: string; lat: number; lng: number; name: string }[]; /** children without a place on the map */ without: string[] }[]; kinds: [string, string][]; kind: string; w: W; start: Action }) {
  const [route, setRoute] = useState(routes[0]?.id ?? ""); const chosen = routes.find((r) => r.id === route); const [kind, setKind] = useState(first); const saved = (kind === "dropoff" ? school : null) ?? chosen?.start ?? null; const atSchool = kind === "dropoff" && !!school;
  const stops = useMemo<Mark[]>(() => (chosen?.stops ?? []).map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, kind: "spot", dim: true })), [chosen]); // the pick-up points, so the map opens on the route
  const [pick, setPick] = useState<{ lat: number; lng: number } | null>(null); const [gps, setGps] = useState(""); const at = pick ?? (saved ? { lat: saved[0], lng: saved[1] } : null);
  const [named, setNamed] = useState({ text: "", n: 0 }); const forget = () => setNamed((x) => ({ ...x, text: "" })); const onPick = useCallback((p: { lat: number; lng: number }) => { setPick(p); setNamed((x) => ({ ...x, text: "" })); }, []);
  const here = () => { if (!navigator.geolocation) return setGps(w.noGps); setGps(w.finding); navigator.geolocation.getCurrentPosition((g) => { onPick({ lat: g.coords.latitude, lng: g.coords.longitude }); setGps(""); }, () => setGps(w.denied), { enableHighAccuracy: true, timeout: 20000 }); };
  const pre = usePreview(route, kind, at); const p = pre.p; const mine = p?.ways[pre.pick];
  const lines: Line[] = !p ? [] : mine ? [...p.ways.flatMap((x, i) => (i === pre.pick ? [] : [{ pts: x.line, kind: "other" as const, pick: i, label: against(x.legs[0] - mine.legs[0], w) }])), { pts: mine.line, kind: "road" }, { pts: p.line.slice(lineAfter(p.line, p.first)), kind: "road" }] : [{ pts: p.line, kind: p.road ? "road" : "plan" }];
  return <section className="card"><ActionForm action={start}>
    <div className="fields"><div><label htmlFor="trip-route">{w.route}</label><select id="trip-route" name="route" value={route} onChange={(e) => { setRoute(e.target.value); setPick(null); forget(); }} required>{routes.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></div></div>
    <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, flexWrap: "wrap" }}><legend className="label">{w.trip}</legend>{kinds.map(([k, v]) => <label key={k} className="check"><input type="radio" name="kind" value={k} checked={k === kind} onChange={() => { setKind(k); setPick(null); forget(); }} /> {v}</label>)}</fieldset>
    <div className="stack-s" id="trip-start"><span className="label">{w.startHere}</span><PlaceSearch id="find-start" hidden label={w.findPlace} value={named.text} near={at ?? chosen?.stops[0] ?? null} w={w} onPick={(p) => { setPick({ lat: p.lat, lng: p.lng }); setNamed((x) => ({ text: p.name, n: x.n + 1 })); }} /><p className="small muted" style={{ margin: 0 }}>{w.startHint}</p>
      <BusMap marks={stops} lines={lines} onLine={pre.choose} credit={!!p?.road} pick={at && { ...at, look: named.n, label: named.text ? `${w.start}: ${named.text}` : w.start, kind: "start" }} onPick={onPick} label={w.startHere} height={260} words={{ map: w.mapView, satellite: w.satellite }} />
      <div className="row" style={{ flexWrap: "wrap" }}><button type="button" className="btn slim" onClick={here}>{w.useHere}</button>{gps && <span className="small muted">{gps}</span>}<span className="small muted" id="trip-start-state">{at ? (atSchool ? (pick ? w.startOther : w.startSchool) : pick ? w.startNew : w.startSaved) : w.startNone}</span></div>
      <input type="hidden" name="lat" value={pick?.lat ?? ""} /><input type="hidden" name="lng" value={pick?.lng ?? ""} /></div>
    {!!chosen?.without.length && <div className="note" id="bus-without"><p style={{ margin: 0 }}>{w.noPlaceYet} <b>{chosen.without.join(", ")}</b></p><p style={{ margin: ".5rem 0 0" }}><Link className="btn slim" href={`/app/bus/spots?route=${chosen.id}`}>{w.putThem}</Link></p></div>}
    <PreviewCards x={pre} w={w} />
    <p className="small muted">{w.toldOnStart}</p>
    <div><Submit className="btn primary big">{w.startTrip}</Submit></div></ActionForm></section>;
}
