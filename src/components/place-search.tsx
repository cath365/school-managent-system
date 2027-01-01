"use client";
import "./places.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Place, PlaceKind } from "@/lib/places";

/* A box to type the name of a place in: "Mtendere East", a school, a clinic. The places come as you type (/app/bus/find), the nearest first when names are
   alike. Places chosen before are kept on this phone, and offered when the box is empty. */
export type { Place };
type W = Record<string, string>; type At = { lat: number; lng: number } | null;
const KEY = "bus-places"; const KEEP = 5; const km = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`);
const ICON: Record<PlaceKind | "back" | "find" | "pin", ReactNode> = {
  pin: <><path d="M12 21.500s-7-6-7-11.500a7 7 0 0 1 14 0c0 5.500-7 11.500-7 11.500z" /><circle cx="12" cy="10" r="2.500" /></>, area: null, town: null, village: null, other: null, find: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>, back: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  school: <><path d="m2 9 10-5 10 5-10 5z" /><path d="M6 11.500V16c3 2.500 9 2.500 12 0v-4.500" /></>, clinic: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></>, market: <><path d="M4 9h16l-1.500 11h-13z" /><path d="M8.500 9V7a3.500 3.500 0 0 1 7 0v2" /></>, bus: <><rect x="5" y="4" width="14" height="13" rx="2.500" /><path d="M5 11h14M8 17v2.500M16 17v2.500" /></>,
  fuel: <><path d="M5 20V5.500A1.500 1.500 0 0 1 6.500 4h6A1.500 1.500 0 0 1 14 5.500V20M3.500 20h12M5 11h9" /><path d="M14 9h2.500v7a1.500 1.500 0 0 0 3 0V9L17 6.500" /></>, police: <path d="M12 3 5 6v5.500c0 4.500 3 7.500 7 9.500 4-2 7-5 7-9.500V6z" />, church: <path d="M12 3v7M9.500 5.500h5M5 20v-6l7-4 7 4v6z" />, hotel: <path d="M4 19V6M4 15h16v4M20 15v-2a3 3 0 0 0-3-3H10v5" />,
};
const Icon = ({ k }: { k: keyof typeof ICON }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[k] ?? ICON.pin}</svg>;
const kept = (): Place[] => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(x) ? x.filter((y) => y?.name && typeof y.lat === "number" && typeof y.lng === "number").slice(0, KEEP) : []; } catch { return []; } };
const keep = (x: Place) => { try { const { m: _, ...y } = x; localStorage.setItem(KEY, JSON.stringify([y, ...kept().filter((z) => z.name !== x.name)].slice(0, KEEP))); } catch { /* private window */ } };
export const askPlaces = async (q: string, near: At, signal?: AbortSignal): Promise<Place[]> => { const r = await fetch(`/app/bus/find?${new URLSearchParams({ q, ...(near && { lat: near.lat.toFixed(3), lng: near.lng.toFixed(3) }) })}`, { cache: "no-store", signal }); if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); return ((await r.json()) as { places?: Place[] }).places ?? []; };

/** `value`: the name shown when nothing is being typed. `extra`: places offered before anything is typed. `both`: the words "A to B" give two places at once. */
export function PlaceSearch({ label, hidden, value = "", near = null, extra = [], w, onPick, onClear, both, id }: { label: string; hidden?: boolean; value?: string; near?: At; extra?: (Place & { here?: boolean })[]; w: W; onPick: (p: Place) => void; onClear?: () => void; both?: (a: Place, b: Place) => void; id: string }) {
  const [text, setText] = useState<string | null>(null); const [got, setGot] = useState<{ q: string; list: Place[]; bad?: boolean } | null>(null); const [open, setOpen] = useState(false); const [at, setAt] = useState(0); const [old, setOld] = useState<Place[]>([]); const [busy, setBusy] = useState(false); const box = useRef<HTMLInputElement>(null); const list = useId(); const place = useRef(near); place.current = near;
  const q = (text ?? "").trim(); const two = both ? q.match(/^(?:from\s+)?(.{2,}?)\s+(?:to|→|->)\s+(.{2,})$/i) : null;
  useEffect(() => { setAt(0); if (q.length < 2) return; const stop = new AbortController(); const wait = setTimeout(() => { askPlaces(two ? two[2] : q, place.current, stop.signal).then((x) => setGot({ q, list: x }), () => { if (!stop.signal.aborted) setGot({ q, list: [], bad: true }); }); }, 220); return () => { clearTimeout(wait); stop.abort(); }; }, [q]); // eslint-disable-line react-hooks/exhaustive-deps -- a letter more, and the last question is dropped
  const typed = q.length >= 2; const now = got?.q === q; const shown: (Place & { here?: boolean })[] = typed ? (two ? [] : (got?.list ?? [])) : [...extra, ...old.filter((x) => !extra.some((y) => y.name === x.name))]; // the last places stay while the next ones come
  const count = two ? 1 : shown.length; const close = () => { setOpen(false); setText(null); };
  const take = (x: Place & { here?: boolean }) => { if (!x.here) keep(x); setGot(null); close(); onPick(x); box.current?.blur(); };
  const takeBoth = async () => { if (!two || busy) return; setBusy(true); try { const [a, b] = await Promise.all([askPlaces(two[1], place.current), askPlaces(two[2], place.current)]); if (a[0] && b[0]) { keep(b[0]); setGot(null); close(); both!(a[0], b[0]); box.current?.blur(); } else setGot({ q, list: [] }); } catch { setGot({ q, list: [], bad: true }); } finally { setBusy(false); } };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); if (two) void takeBoth(); else if (open && (now || !typed) && shown[at]) take(shown[at]); } else if (e.key === "Escape") close(); // Enter never sends the form around it
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); if (count) setAt((at + (e.key === "ArrowDown" ? 1 : count - 1)) % count); }
  };
  return <div className="ps" id={id} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
    <label htmlFor={`${id}-box`} className={hidden ? "sr-only" : undefined}>{label}</label>
    <div className="ps-box"><Icon k="find" /><input ref={box} id={`${id}-box`} type="text" role="combobox" aria-expanded={open && count > 0} aria-controls={list} aria-autocomplete="list" aria-activedescendant={open && count ? `${list}-${at}` : undefined} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" placeholder={w.typePlace} value={text ?? value}
      onFocus={(e) => { setOld(kept()); setOpen(true); e.target.select(); }} onClick={() => { setOld(kept()); setOpen(true); }} onChange={(e) => { setText(e.target.value); setOpen(true); }} onKeyDown={key} />
      {(text || value) && <button type="button" aria-label={w.clear} title={w.clear} onClick={() => { setText(value ? null : ""); setGot(null); onClear?.(); box.current?.focus(); }}>×</button>}</div>
    {open && (count > 0 || typed) && <ul className="ps-list" id={list} role="listbox" aria-label={label} onPointerDown={(e) => e.preventDefault()}>
      {two && <li id={`${list}-0`} role="option" aria-selected className="on" onClick={() => void takeBoth()}><i><Icon k="pin" /></i><span><b>{two[1]} → {two[2]}</b><small>{busy ? w.searching : w.showWay}</small></span></li>}
      {shown.map((x, i) => <li key={`${x.name}${x.lat}${x.lng}`} id={`${list}-${i}`} role="option" aria-selected={i === at} className={i === at ? "on" : ""} data-place={x.name} onMouseEnter={() => setAt(i)} onClick={() => take(x)}>
        <i data-kind={x.here ? "here" : x.kind}><Icon k={typed || x.here || extra.includes(x) ? x.kind : "back"} /></i><span><b>{x.name}</b>{!x.here && <small>{[w[`k_${x.kind}`], x.area].filter(Boolean).join(" · ")}</small>}</span>{x.m !== undefined && <em>{km(x.m)}</em>}</li>)}
      {typed && !two && !shown.length && !now && <li className="ps-say">{w.searching}</li>}{typed && now && !got.list.length && <li className="ps-say" role="status">{got.bad ? w.searchOff : w.noPlace}</li>}</ul>}
  </div>;
}
