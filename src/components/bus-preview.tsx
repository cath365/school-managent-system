"use client";
import { useEffect, useState } from "react";
import { whyThis, type Followed } from "@/lib/bus-guide";
import { chooseBefore } from "./bus-guide";

/* Before the trip starts: the roads to the first stop, the fastest first and why, and how long the whole trip takes. Asked again when the route, the
   trip or the place to start changes, and every 2 minutes while the driver waits. The road tapped here is the one the voice follows. */
type W = Record<string, string>; type Way = Followed & { dists?: number[] };
type Preview = { ways: Way[]; first: { id: string; name: string; place?: string; lat: number; lng: number }; order: string[]; learned: { trips: number; slow: { lat: number; lng: number; s: number }[] }; line: [number, number][]; road: boolean; seconds: number; metres: number };
const EVERY = 2 * 60_000; const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

export function usePreview(route: string, kind: string, at: { lat: number; lng: number } | null) {
  const [got, setGot] = useState<{ key: string; p: Preview | null } | null>(null); const [pick, setPick] = useState(0); const key = at && route ? `route=${route}&kind=${kind}&lat=${at.lat}&lng=${at.lng}` : "";
  useEffect(() => {
    chooseBefore(null); setPick(0); if (!key) return; let stop = false;
    const ask = async () => { if (document.visibilityState !== "visible") return; try { const r = await fetch(`/app/bus/preview?${key}`, { cache: "no-store" }); const j = r.ok ? ((await r.json()) as Preview & { none?: boolean }) : null; if (!stop) { setGot({ key, p: j && !j.none ? j : null }); setPick(0); chooseBefore(null); } } catch { if (!stop) setGot((x) => (x?.key === key ? x : { key, p: null })); } };
    const soon = setTimeout(ask, 600), id = setInterval(ask, EVERY); return () => { stop = true; clearTimeout(soon); clearInterval(id); }; // soon: the driver may still be moving the pin
  }, [key]);
  const p = got?.key === key ? got.p : null; const choose = (i: number) => { setPick(i); chooseBefore(p?.ways[i] ?? null); };
  return { p, pick, choose, busy: !!key && got?.key !== key };
}

export function PreviewCards({ x, w }: { x: ReturnType<typeof usePreview>; w: W }) {
  if (x.busy) return <p className="small muted" id="bus-preview-busy">{w.looking}</p>; const p = x.p; if (!p) return null; const min = (s: number) => Math.max(1, Math.round(s / 60));
  return <section className="bus-next" id="bus-preview"><div><span className="small muted">{w.bestRoads}</span><h2>1. {p.first.name}</h2>{p.first.place && <b className="small" id="bus-preview-place">{p.first.place}</b>}</div>
    {!!p.ways.length && <><p style={{ margin: 0 }} id="bus-preview-why"><b>{whyThis(p.ways, x.pick, w)}</b></p>
      <div className="bus-ways">{p.ways.map((y, i) => { const late = Math.round((y.late ?? 0) / 60); return <button key={i} type="button" data-preview={i} className={i === x.pick ? "bus-way on" : "bus-way"} aria-pressed={i === x.pick} onClick={() => x.choose(i)}>
        <span className="small">{y.own ? w.ownRoad : i === 0 ? w.fastest : w.otherWay}</span><b>{min(y.legs[0])} {w.min}{y.dists && <small> · {km(y.dists[0])}</small>}</b>{y.via && <small>{w.via} {y.via}</small>}{late >= 1 && <small>+{late} {w.min} {w.usual}</small>}</button>; })}</div></>}
    <p className="small muted" style={{ margin: 0 }} id="bus-preview-all">{w.wholeTrip.replace("{n}", String(min(p.seconds))).replace("{km}", km(p.metres))} {p.order.map((n, i) => `${i + 1}. ${n}`).join(" · ")}{!p.road && ` ${w.guess}`}</p>
    {!!p.learned.slow.length && <p className="small" style={{ margin: 0 }} id="bus-slow-places">{w.slowPlaces.replace("{k}", String(p.learned.slow.length)).replace("{n}", String(min(p.learned.slow.reduce((n, x) => n + x.s, 0))))}</p>}
    <p className="small muted" style={{ margin: 0 }} id="bus-learned" data-trips={p.learned.trips}>{!p.learned.trips ? w.learnedNone : p.learned.trips < 5 ? w.learnedFew.replace("{k}", String(p.learned.trips)) : w.learned}</p></section>;
}
