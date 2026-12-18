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
/* Ringtones, made here so there is no sound file to load: [start, note, length, wave, loudness]. */
type Note = [number, number, number, OscillatorType, number];
const twice = (n: Note[], gap: number): Note[] => [...n, ...n.map(([a, ...x]) => [a + gap, ...x] as Note)];
export const TONES: Record<string, Note[]> = {
  bell: twice([[0, 880, 0.55, "sine", 0.5], [0, 1760, 0.55, "sine", 0.18], [0.18, 1174.7, 0.55, "sine", 0.5], [0.18, 2349, 0.55, "sine", 0.18]], 0.7),
  chime: [[0, 1318.5, 0.9, "sine", 0.4], [0.22, 1046.5, 0.9, "sine", 0.4], [0.44, 784, 1.2, "sine", 0.45]],
  marimba: twice([[0, 523.3, 0.25, "triangle", 0.55], [0.12, 659.3, 0.25, "triangle", 0.55], [0.24, 784, 0.25, "triangle", 0.55], [0.36, 1046.5, 0.4, "triangle", 0.55]], 0.75),
  digital: [0, 0.16, 0.32, 0.7, 0.86, 1.02].map((a) => [a, 1000, 0.1, "square", 0.12] as Note),
  soft: [[0, 659.3, 0.7, "sine", 0.3], [0.25, 987.8, 0.9, "sine", 0.25]],
  alarm: [0, 0.25, 0.5, 0.75, 1, 1.25].map((a, i) => [a, i % 2 ? 760 : 960, 0.22, "sawtooth", 0.16] as Note),
};
export const toneOf = () => { const t = get("tone") ?? "bell"; return t === "own" ? (get("own") ? "own" : "bell") : t in TONES ? t : "bell"; };
let own: HTMLAudioElement | null = null;
/** Plays the ringtone chosen on this device, or the one given to try it. */
export function ring(tone = toneOf()) {
  wake();
  if (tone === "own") { const src = get("own"); if (src) { own?.pause(); own = new Audio(src); const a = own; void a.play().catch(() => {}); setTimeout(() => a.pause(), 3800); return; } tone = "bell"; }
  if (!audio || audio.state !== "running") return;
  for (const [at, note, long, wave, loud] of TONES[tone] ?? TONES.bell) {
    const o = audio.createOscillator(); const g = audio.createGain(); const t = audio.currentTime + at;
    o.type = wave; o.frequency.value = note; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + long + 0.05);
  }
}
const me = Math.random().toString(36).slice(2);
/** With several tabs open only one of them rings. */
function ringOnce() {
  if (get("mute") === "1") return; const [who, at] = (get("ring") ?? "").split("|"); if (who !== me && Date.now() - Number(at) < 6000) return;
  put("ring", `${me}|${Date.now()}`); ring(); try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([300, 150, 300]); } catch { /* not a phone */ }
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
export function Alerts({ start, words: w, list = "/app/alerts" }: { start: number; words: AlertWords; list?: string }) {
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
    <Link className="icon-btn" href={list} aria-label={`${w.notifications} (${s.n})`} title={w.notifications}>{shown.length ? <BellRing size={20} className="shake" /> : <Bell size={20} />}{s.n > 0 && <span className="dot">{s.n > 99 ? "99+" : s.n}</span>}</Link>
    {shown.length > 0 && <div className="popup no-print" role="alertdialog" aria-label={w.notifications}>
      {shown.map((i) => <div key={i.id} className="popup-item"><BellRing size={22} className="shake" aria-hidden /><div><p className="small"><b>{i.kind}</b>{i.from && <span className="muted"> · {i.from}</span>}</p><p className="popup-title">{i.title}</p></div><button type="button" className="btn primary slim" onClick={() => open(i)}>{w.open}</button></div>)}
      {s.n > s.items.length && <p className="small"><Link href={list}>{s.n - s.items.length} {w.more}</Link></p>}
      {note && <p className="small muted">{note}</p>}
      <div className="row between">{offer ? <button type="button" className="btn slim" onClick={also}>{w.also}</button> : <span />}<button type="button" className="btn slim" onClick={wait}>{w.later}</button></div>
    </div>}
  </>;
}

/* ------------------------------------------------------------------ the settings card */

export type ToneWords = Record<"tone" | "bell" | "chime" | "marimba" | "digital" | "soft" | "alarm" | "own" | "pick" | "ownHint" | "tooBig" | "cantPlay" | "phone", string>;
export function AlertSettings({ words: w, tones: tw }: { words: Record<"sound" | "test" | "push" | "pushHint" | "blocked" | "failed" | "setup" | "iphone" | "none", string>; tones: ToneWords }) {
  const [ready, setReady] = useState(false); const [sound, setSound] = useState(true); const [tone, setTone] = useState("bell"); const [hasOwn, setHasOwn] = useState(false); const [toneNote, setToneNote] = useState("");
  useEffect(() => { setTone(toneOf()); setHasOwn(!!get("own")); }, []);
  const choose = (v: string) => { setToneNote(""); setTone(v); put("tone", v); ring(v); };
  const upload = (file: File | undefined) => {
    setToneNote(""); if (!file) return; if (!file.type.startsWith("audio/")) return setToneNote(tw.cantPlay); if (file.size > 1_000_000) return setToneNote(tw.tooBig);
    const r = new FileReader(); r.onload = () => {
      const src = String(r.result); const test = new Audio(src);
      test.oncanplaythrough = () => { try { localStorage.setItem("alerts-own", src); } catch { return setToneNote(tw.tooBig); } setHasOwn(true); choose("own"); };
      test.onerror = () => setToneNote(tw.cantPlay); test.load();
    }; r.readAsDataURL(file);
  }; const [on, setOn] = useState(false); const [busy, setBusy] = useState(false); const [note, setNote] = useState("");
  useEffect(() => { setSound(get("mute") !== "1"); setOn(canPush() && get("push") === "on" && Notification.permission === "granted"); setReady(true); }, []);
  const push = async (want: boolean) => { setBusy(true); setNote(""); if (want) { const r = await pushOn(); setOn(r === "on"); if (r !== "on") setNote(r === "blocked" ? w.blocked : w.failed); } else { await pushOff(); setOn(false); } setBusy(false); };
  const iphone = ready && /iPhone|iPad/.test(navigator.userAgent);
  return <div className="stack-s">
    <label className="check"><input type="checkbox" name="sound" checked={sound} onChange={(e) => { setSound(e.target.checked); put("mute", e.target.checked ? "0" : "1"); }} /> {w.sound}</label>
    <fieldset className="tones" disabled={!sound}><legend className="small"><b>{tw.tone}</b></legend>
      <div className="row">{(["bell", "chime", "marimba", "digital", "soft", "alarm"] as const).map((k) => <label key={k} className={`tone${tone === k ? " on" : ""}`}><input type="radio" name="tone" value={k} checked={tone === k} onChange={() => choose(k)} /> {tw[k]}</label>)}
        {hasOwn && <label className={`tone${tone === "own" ? " on" : ""}`}><input type="radio" name="tone" value="own" checked={tone === "own"} onChange={() => choose("own")} /> {tw.own}</label>}</div>
      <label className="btn slim file-pick">{tw.pick}<input type="file" name="own_tone" accept="audio/*" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} /></label> <span className="hint">{tw.ownHint}</span>
      {toneNote && <p className="note bad" role="status">{toneNote}</p>}
    </fieldset>
    {ready && (canPush() ? <label className="check"><input type="checkbox" name="push" checked={on} disabled={busy} onChange={(e) => void push(e.target.checked)} /> {w.push} <span className="muted small">{w.pushHint}</span></label> : <p className="note">{iphone ? w.iphone : w.none}</p>)}
    {busy && <p className="small muted" role="status"><span className="spinner" aria-hidden /> {w.setup}</p>}
    {note && <p className="note bad" role="status">{note}</p>}
    <div><button type="button" className="btn slim" onClick={() => { wake(); setTimeout(() => ring(), 80); }}>{w.test}</button></div>
    <p className="hint">{tw.phone}</p>
  </div>;
}
export function MarkAllSeen({ children }: { children: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false);
  return <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); try { await ask({ all: true }); window.dispatchEvent(new Event("alerts-changed")); router.refresh(); } finally { setBusy(false); } }}>{children}</button>;
}
