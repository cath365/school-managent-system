"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Bell, BellRing } from "lucide-react";

type Item = { id: string; kind: string; title: string; from: string; href: string };
type State = { n: number; items: Item[] };
export type AlertWords = Record<"notifications" | "open" | "later" | "more" | "also" | "blocked" | "failed" | "setup", string>;

/* Small choices kept on this device only. */
const get = (k: string) => { try { return localStorage.getItem(`alerts-${k}`); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(`alerts-${k}`, v); } catch { /* private window */ } };
const ask = async (body: object) => { const r = await fetch("/app/alerts/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };

/* ------------------------------------------------------------------------ sound */

let audio: AudioContext | null = null;
/** Browsers allow sound only after the person has touched the page once. */
const wake = () => { try { audio ??= new AudioContext(); if (audio.state === "suspended") void audio.resume(); } catch { /* no sound here */ } };
/** A bell: two rising notes, twice. Made here, so there is no sound file to load. */
export function ring() {
  wake(); if (!audio || audio.state !== "running") return;
  for (const [at, note] of [[0, 880], [0.18, 1174.7], [0.7, 880], [0.88, 1174.7]]) for (const [times, loud] of [[1, 0.5], [2.01, 0.18]]) {
    const o = audio.createOscillator(); const g = audio.createGain(); const t = audio.currentTime + at;
    o.frequency.value = note * times; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.6);
  }
}
const me = Math.random().toString(36).slice(2);
/** With several tabs open only one of them rings. */
function ringOnce() {
  if (get("mute") === "1") return; const [who, at] = (get("ring") ?? "").split("|"); if (who !== me && Date.now() - Number(at) < 6000) return;
  put("ring", `${me}|${Date.now()}`); ring(); try { navigator.vibrate?.([300, 150, 300]); } catch { /* not a phone */ }
}

/* --------------------------------------------------------------- phones, site closed */

const canPush = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** Allows notifications on this device while the site is closed. */
async function pushOn(): Promise<"on" | "blocked" | "failed"> {
  try {
    if ((await Notification.requestPermission()) !== "granted") return "blocked";
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }); await navigator.serviceWorker.ready;
    const { key } = await ask({ want: "key" }); const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    let sub = await reg.pushManager.getSubscription(); const old = sub?.options.applicationServerKey;
    if (sub && old && String(new Uint8Array(old)) !== String(raw)) { await sub.unsubscribe(); sub = null; }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    await ask({ push: sub.toJSON() }); put("push", "on"); return "on";
  } catch (e) { console.error(e); return "failed"; }
}
async function pushOff() {
  put("push", "off"); const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  if (sub) { await ask({ unpush: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}

/* ------------------------------------------------------------------- bell and pop-up */

const EVERY = 4000, RING_FOR = 15, AGAIN = 75; // rings every 4 seconds for a minute, and again every 5 minutes until answered
/** The bell in the top bar, and the card that pops up and rings until the person opens it or taps Later. */
export function Alerts({ start, words: w }: { start: number; words: AlertWords }) {
  const router = useRouter(); const path = usePathname(); const query = useSearchParams().toString(); const here = query ? `${path}?${query}` : path;
  const [s, set] = useState<State>({ n: start, items: [] }); const [later, setLater] = useState<Record<string, number>>({}); const [now, setNow] = useState(0); const [offer, setOffer] = useState(false); const [note, setNote] = useState("");
  const at = useRef(here); useEffect(() => { at.current = here; }, [here]);
  const check = useCallback(async (more: object = {}) => { try { set(await ask({ at: at.current, ...more })); } catch { /* signed out or offline: try again later */ } setNow(Date.now()); }, []);

  useEffect(() => { try { setLater(JSON.parse(get("later") ?? "{}")); } catch { /* start fresh */ } }, []);
  useEffect(() => { void check(); }, [here, check]);
  useEffect(() => {
    let timer = 0; const loop = () => { timer = window.setTimeout(() => { void check(); loop(); }, document.hidden ? 60_000 : 12_000); };
    const seen = () => { if (!document.hidden) { void check(); clearTimeout(timer); loop(); } }; const told = () => void check();
    loop(); document.addEventListener("visibilitychange", seen); window.addEventListener("alerts-changed", told); window.addEventListener("pointerdown", wake); window.addEventListener("keydown", wake);
    const sw = "serviceWorker" in navigator ? navigator.serviceWorker : null; sw?.addEventListener("message", told);
    // Signing in again ties this device to the new sign-in
    if (canPush()) { if (get("push") === "on" && Notification.permission === "granted") void pushOn(); else setOffer(get("push") !== "off" && Notification.permission !== "denied"); }
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", seen); window.removeEventListener("alerts-changed", told); window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); sw?.removeEventListener("message", told); };
  }, [check]);

  const shown = useMemo(() => s.items.filter((i) => !(later[i.id] > now)), [s.items, later, now]); const key = shown.map((i) => i.id).join();
  useEffect(() => {
    if (!key) return; let n = 0; ringOnce();
    const bell = setInterval(() => { if (++n % AGAIN < RING_FOR) ringOnce(); }, EVERY);
    const flash = setInterval(() => { const t = document.title; document.title = t.startsWith("🔔 ") ? t.slice(3) : `🔔 ${t}`; }, 1200);
    return () => { clearInterval(bell); clearInterval(flash); if (document.title.startsWith("🔔 ")) document.title = document.title.slice(3); };
  }, [key]);

  const open = (i: Item) => { set((x) => ({ n: Math.max(0, x.n - 1), items: x.items.filter((y) => y.id !== i.id) })); void check({ seen: [i.id] }); router.push(i.href); };
  const wait = () => { const until = Date.now() + 10 * 60_000; const next = Object.fromEntries([...Object.entries(later).filter(([, v]) => v > Date.now()), ...shown.map((i) => [i.id, until])]); put("later", JSON.stringify(next)); setLater(next); setNow(Date.now()); };
  const also = async () => { setOffer(false); setNote(w.setup); const r = await pushOn(); setNote(r === "on" ? "" : r === "blocked" ? w.blocked : w.failed); };

  return <>
    <Link className="icon-btn" href="/app/alerts" aria-label={`${w.notifications} (${s.n})`} title={w.notifications}>{shown.length ? <BellRing size={20} className="shake" /> : <Bell size={20} />}{s.n > 0 && <span className="dot">{s.n > 99 ? "99+" : s.n}</span>}</Link>
    {shown.length > 0 && <div className="popup no-print" role="alertdialog" aria-label={w.notifications}>
      {shown.map((i) => <div key={i.id} className="popup-item"><BellRing size={22} className="shake" aria-hidden /><div><p className="small"><b>{i.kind}</b>{i.from && <span className="muted"> · {i.from}</span>}</p><p className="popup-title">{i.title}</p></div><button type="button" className="btn primary slim" onClick={() => open(i)}>{w.open}</button></div>)}
      {s.n > s.items.length && <p className="small"><Link href="/app/alerts">{s.n - s.items.length} {w.more}</Link></p>}
      {note && <p className="small muted">{note}</p>}
      <div className="row between">{offer ? <button type="button" className="btn slim" onClick={also}>{w.also}</button> : <span />}<button type="button" className="btn slim" onClick={wait}>{w.later}</button></div>
    </div>}
  </>;
}

/* ------------------------------------------------------------------ the settings card */

export function AlertSettings({ words: w }: { words: Record<"sound" | "test" | "push" | "pushHint" | "blocked" | "failed" | "setup" | "iphone" | "none", string> }) {
  const [ready, setReady] = useState(false); const [sound, setSound] = useState(true); const [on, setOn] = useState(false); const [busy, setBusy] = useState(false); const [note, setNote] = useState("");
  useEffect(() => { setSound(get("mute") !== "1"); setOn(canPush() && get("push") === "on" && Notification.permission === "granted"); setReady(true); }, []);
  const push = async (want: boolean) => { setBusy(true); setNote(""); if (want) { const r = await pushOn(); setOn(r === "on"); if (r !== "on") setNote(r === "blocked" ? w.blocked : w.failed); } else { await pushOff(); setOn(false); } setBusy(false); };
  const iphone = ready && /iPhone|iPad/.test(navigator.userAgent);
  return <div className="stack-s">
    <label className="check"><input type="checkbox" name="sound" checked={sound} onChange={(e) => { setSound(e.target.checked); put("mute", e.target.checked ? "0" : "1"); }} /> {w.sound}</label>
    {ready && (canPush() ? <label className="check"><input type="checkbox" name="push" checked={on} disabled={busy} onChange={(e) => void push(e.target.checked)} /> {w.push} <span className="muted small">{w.pushHint}</span></label> : <p className="note">{iphone ? w.iphone : w.none}</p>)}
    {busy && <p className="small muted" role="status"><span className="spinner" aria-hidden /> {w.setup}</p>}
    {note && <p className="note bad" role="status">{note}</p>}
    <div><button type="button" className="btn slim" onClick={() => { wake(); setTimeout(ring, 80); }}>{w.test}</button></div>
  </div>;
}
export function MarkAllSeen({ children }: { children: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false);
  return <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); try { await ask({ all: true }); window.dispatchEvent(new Event("alerts-changed")); router.refresh(); } finally { setBusy(false); } }}>{children}</button>;
}
