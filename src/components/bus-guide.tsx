"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BETTER, guideNow, keepWay, nice, whyThis, type Followed, type Turn } from "@/lib/bus-guide";

/* The voice that guides the driver, and the big arrow. The phone itself speaks (no service, no cost). Browsers stay silent until the page has been
   tapped: starting the trip is a tap, so the voice begins by itself then; after opening the page again the driver taps "Voice". lib/bus-guide.ts */
type W = Record<string, string>; type P = { lat: number; lng: number; accuracy: number };
const KEY = "bus-voice"; const REROUTE_MS = 15_000;
const TURN: Record<string, number> = { left: -90, "slight left": -45, "sharp left": -135, right: 90, "slight right": 45, "sharp right": 135, uturn: 180 };

function speak(text: string, lang: string, now: boolean) {
  try { const s = window.speechSynthesis; if (!s) return; if (now) s.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.volume = 1; u.rate = 0.95; const v = s.getVoices().find((x) => x.lang.replace("_", "-").startsWith(lang.slice(0, 2))); if (v) u.voice = v; s.speak(u); } catch { /* a phone without a voice: the arrow still shows */ }
}

/** The road the driver tapped before the trip started: followed to the first stop. */
let before: { way: Followed; at: number } | null = null;
export const chooseBefore = (way: Followed | null) => { before = way && { way, at: Date.now() }; };

/** Follows the chosen way: says each turn once, asks for a new way when the bus leaves it, and says why when the way changes. */
export function useGuide<T extends Followed>({ stop, title, list, pos, spoken, lang, reroute }: { stop: string; title: string; list: T[] | null; pos: P | null; spoken: W; lang: string; reroute: () => void }) {
  const [on, setOn] = useState(false); const [chosen, setChosen] = useState(0); const [turn, setTurn] = useState<{ turn: Turn; to: number } | null>(null); const live = useRef(false); live.current = on;
  const f = useRef<{ stop: string; list: T[] | null; way: T | null; hand: boolean; at: number; said: number; off: number; asked: number }>({ stop: "", list: null, way: null, hand: false, at: 0, said: -1, off: 0, asked: 0 });
  const last = useRef(""); const tell = useCallback((text: string, now = false) => { last.current = text; if (live.current) speak(text, lang, now); }, [lang]);
  /** The voice begins, unless this phone switched it off: at a tap that starts the way. */
  const wake = useCallback(() => { let kept = "1"; try { kept = localStorage.getItem(KEY) ?? "1"; } catch { /* private window */ } if (kept === "1") { live.current = true; setOn(true); } }, []);
  useEffect(() => { if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) wake(); return () => { try { window.speechSynthesis?.cancel(); } catch { /* no voice */ } }; }, [wake]);
  useEffect(() => { // new ways: the next stop's, or this one's again
    const x = f.current; if (!list?.length || x.list === list) return; const fresh = x.stop !== stop; const wish = fresh && before && Date.now() - before.at < 10 * 60_000 ? before.way : null; if (fresh) before = null;
    const k = wish ? { pick: keepWay(wish, list, true).pick, changed: true } : fresh ? { pick: 0, changed: true } : keepWay(x.way, list, x.hand);
    const lost = x.off >= 3; Object.assign(x, { stop, list, way: list[k.pick], at: 0, said: -1, off: 0, ...((fresh || k.changed) && { hand: k.pick > 0 }) }); setChosen(k.pick);
    if (fresh) tell(`${title} ${whyThis(list, k.pick, spoken)}`, true); else if (k.changed) tell(`${lost ? spoken.newWay : spoken.betterWay} ${whyThis(list, k.pick, spoken)}`, true);
    else if (x.hand && list[k.pick].legs[0] - list[0].legs[0] >= BETTER) tell(`${spoken.fasterNow} ${whyThis(list, 0, spoken)}`); // the driver chose this road: the faster one is offered, not taken
    else if (pos) { const g = guideNow(list[k.pick], pos, 0, -1); if (g.to > 60) x.said = g.say; } // the same way drawn again: what was said isn't said twice
  }, [list, stop, title, spoken, tell, pos]);
  useEffect(() => {
    const x = f.current; if (!pos || !list || !x.way || x.stop !== stop) { setTurn(null); return; } const g = guideNow(x.way, pos, x.at, x.said); setTurn(g.turn && { turn: g.turn, to: g.to });
    if (g.off) { if (pos.accuracy <= 50) x.off++; if (x.off >= 3 && Date.now() - x.asked > REROUTE_MS) { x.asked = Date.now(); reroute(); } return; }
    x.off = 0; x.at = g.at; x.said = g.say; if (g.text) tell(g.text, g.to < 150);
  }, [pos, list, chosen, stop, tell, reroute]);
  const choose = useCallback((i: number) => { const x = f.current; if (!x.list?.[i] || x.way === x.list[i]) return; Object.assign(x, { way: x.list[i], hand: true, at: 0, said: -1, off: 0 }); setChosen(i); tell(whyThis(x.list, i, spoken), true); }, [spoken, tell]);
  const toggle = () => { const v = !on; live.current = v; setOn(v); try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* private window */ } if (v) speak(last.current || spoken.voiceOn, lang, true); else try { window.speechSynthesis?.cancel(); } catch { /* no voice */ } };
  return { on, toggle, wake, again: () => speak(turn ? `${nice(turn.to).replace(" km", ` ${spoken.kilometres}`).replace(/ m$/, ` ${spoken.metres}`)}. ${turn.turn.text}` : last.current, lang, true), chosen: list && chosen < list.length ? chosen : 0, faster: !!list?.[chosen] && list[chosen].legs[0] - list[0].legs[0] >= BETTER, choose, turn, tell };
}

export function GuideBar({ guide, why, w }: { guide: { on: boolean; toggle: () => void; again: () => void; turn: { turn: Turn; to: number } | null }; why: string; w: W }) {
  const t = guide.turn; const arrive = t?.turn.type === "arrive"; const round = /round|rotary/.test(t?.turn.type ?? "");
  return <section className="bus-guide" id="bus-guide" data-on={guide.on || undefined}>
    {t && <div className="bus-guide-turn"><svg viewBox="0 0 48 48" width="56" height="56" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
      {arrive ? <><path d="M14 44V6" /><path d="M14 8h22l-6 8 6 8H14" fill="currentColor" strokeWidth="3" /></> : round ? <><circle cx="24" cy="26" r="11" /><path d="M24 15V5M17 11l7-7 7 7" /></> : <g transform={`rotate(${TURN[t.turn.side] ?? 0} 24 24)`}><path d="M24 43V8M11 20 24 7l13 13" /></g>}</svg>
      <div><b data-to={t.to}>{nice(t.to)}</b><span>{t.turn.text}</span></div></div>}
    {why && <p id="bus-why">{why}</p>}
    <div className="row"><button type="button" className="btn slim" id="bus-voice" aria-pressed={guide.on} onClick={guide.toggle}>{guide.on ? w.voiceStop : w.voiceStart}</button><button type="button" className="btn slim" onClick={guide.again}>{w.sayAgain}</button></div>
  </section>;
}
