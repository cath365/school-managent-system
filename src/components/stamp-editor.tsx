"use client";
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Download, Printer, RotateCcw } from "lucide-react";
import { ActionForm, Submit } from "./client";
import { DateStamp, StampAt } from "./date-stamp";
import type { FormState } from "@/lib/core";
import { INKS, PAPERS, PLACE_START, SHAPES, type Paper, type Place, type Stamp } from "@/lib/stamp";

type W = Record<string, string>;
export function StampEditor({ start, day, ended, action, w, inks, shapes, papers, names }: { start: Stamp; day: string; ended: boolean; action: (p: FormState, f: FormData) => Promise<FormState>; w: W; inks: W; shapes: W; papers: Record<Paper, ReactNode>; names: Record<Paper, string> }) {
  const [v, setV] = useState(start); const up = (x: Partial<Stamp>) => setV((o) => ({ ...o, ...x })); const big = useRef<HTMLDivElement>(null);
  const text = (k: "top" | "bottom" | "office" | "label", label: string, max: number, hint?: string) => <div><label htmlFor={`s-${k}`}>{label}</label><input id={`s-${k}`} name={k} value={v[k]} maxLength={max} onChange={(e) => up({ [k]: e.target.value })} />{hint && <p className="hint">{hint}</p>}</div>;
  /** Saves the stamp as a picture with a see-through background, to use in letters and messages. */
  const download = async () => {
    const svg = big.current?.querySelector("svg"); if (!svg) return; const box = svg.viewBox.baseVal, k = 1400 / box.width; const copy = svg.cloneNode(true) as SVGSVGElement; copy.setAttribute("width", String(box.width * k)); copy.setAttribute("height", String(box.height * k)); copy.removeAttribute("style");
    const img = new Image(); img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" })); await img.decode();
    const c = document.createElement("canvas"); c.width = box.width * k; c.height = box.height * k; c.getContext("2d")!.drawImage(img, 0, 0); URL.revokeObjectURL(img.src);
    c.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${w.file}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png");
  };
  return <ActionForm action={action} className="studio stamp-studio">
    <div className="stack"><section className="card stack"><h2>{w.details}</h2><div className="fields">{text("top", w.top, 60, w.topHint)}{text("bottom", w.bottom, 60, w.bottomHint)}{text("office", w.office, 30, w.officeHint)}{text("label", w.label, 20, w.labelHint)}</div>
      <fieldset className="plain"><legend className="label">{w.shape}</legend><div className="row">{Object.keys(SHAPES).map((k) => <label key={k} className={`design stamp-pick ${v.shape === k ? "on" : ""}`}><input className="sr" type="radio" name="shape" value={k} checked={v.shape === k} onChange={() => up({ shape: k })} /><DateStamp s={{ ...v, shape: k }} day={day} tilt={0} className="mini-stamp" /><b>{shapes[k]}</b></label>)}</div></fieldset>
      <fieldset className="plain"><legend className="label">{w.ink}</legend><div className="swatches">{Object.entries(INKS).map(([k, c]) => <label key={k} title={inks[k]}><input type="radio" name="ink" value={k} checked={v.ink === k} onChange={() => up({ ink: k })} /><span style={{ background: c.ink }} /><span className="sr">{inks[k]}</span></label>)}</div></fieldset></section>
      <section className="card stack-s"><h2>{w.where}</h2><p className="hint" style={{ marginTop: 0 }}>{w.whereHint}</p>{(["receipts", "reports", "certificates"] as const).map((k) => <label key={k} className="check"><input type="checkbox" name={k} checked={v[k]} onChange={(e) => up({ [k]: e.target.checked })} /> {w[k]}</label>)}</section>
      <div className="row"><Submit>{w.save}</Submit></div></div>
    <input type="hidden" name="place" value={JSON.stringify(v.place)} />
    <div className="stack"><section className="card stack stamp-see"><p className="muted small">{w.today}</p><div ref={big} className={`stamp-big ${ended ? "ended" : ""}`}><DateStamp s={v} day={day} />{ended && <b className="stamp-sample" aria-hidden>{w.sample}</b>}</div>{ended ? <p className="note">{w.ended}</p> : <><div className="row no-print"><button type="button" className="btn" onClick={download}><Download size={17} /> {w.download}</button><button type="button" className="btn" onClick={() => print()}><Printer size={17} /> {w.print}</button></div><p className="hint">{w.downloadHint}</p></>}</section></div>
    <Placing v={v} day={day} papers={papers} names={names} w={w} move={(k, p) => setV((o) => ({ ...o, place: { ...o.place, [k]: { ...o.place[k], ...p } } }))} />
  </ActionForm>;
}

const on = (v: Stamp, k: Paper) => v[k === "letters" ? "certificates" : k];
/** A real paper with the stamp on it. Tap the paper to put the stamp there, or drag the stamp; arrow keys move it too. */
function Placing({ v, day, papers, names, w, move }: { v: Stamp; day: string; papers: Record<Paper, ReactNode>; names: Record<Paper, string>; w: W; move: (k: Paper, p: Partial<Place>) => void }) {
  const [k, setK] = useState<Paper>("receipts"); const box = useRef<HTMLDivElement>(null); const drag = useRef<{ dx: number; dy: number } | null>(null); const at = v.place[k];
  const spot = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }; };
  const keep = (n: number) => Math.round(Math.min(98, Math.max(2, n)) * 10) / 10;
  const onStamp = (e: { target: EventTarget }) => !!(e.target as Element).closest(".at-stamp");
  const down = (e: PointerEvent) => { if (e.button || !onStamp(e)) return; const p = spot(e); drag.current = { dx: at.x - p.x, dy: at.y - p.y }; box.current!.setPointerCapture(e.pointerId); e.preventDefault(); };
  const tap = (e: MouseEvent) => { if (onStamp(e)) return; const p = spot(e); move(k, { x: keep(p.x), y: keep(p.y) }); };
  const go = (e: PointerEvent) => { if (!drag.current) return; const p = spot(e); move(k, { x: keep(p.x + drag.current.dx), y: keep(p.y + drag.current.dy) }); };
  const up = () => { drag.current = null; };
  const key = (e: KeyboardEvent) => { const step = e.shiftKey ? 5 : 1; const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key]; if (!d) return; e.preventDefault(); move(k, { x: keep(at.x + d[0]), y: keep(at.y + d[1]) }); };
  return <section className="card stack place-card no-print"><div><h2>{w.placeTitle}</h2><p className="hint" style={{ marginTop: 0 }}>{w.placeHint}</p></div>
    <div className="tabs" role="tablist">{PAPERS.map((p) => <button key={p} type="button" role="tab" aria-selected={k === p} className={`tab ${k === p ? "on" : ""}`} onClick={() => setK(p)}>{names[p]}</button>)}</div>
    {!on(v, k) && <p className="note">{w.notOn}</p>}
    <div className="place-grid"><div className={`place-paper place-${k}`}><div ref={box} className="place-box" onPointerDown={down} onClick={tap} onPointerMove={go} onPointerUp={up} onPointerCancel={up} aria-label={w.placeTitle}>
      {papers[k]}<div className="place-on" tabIndex={0} role="group" aria-label={w.keys} onKeyDown={key}><StampAt s={v} day={day} label={k === "receipts" ? w.paid : undefined} at={at} /></div></div></div>
      <div className="stack-s place-tools"><div><label htmlFor="pl-size">{w.size}</label><input id="pl-size" type="range" min={6} max={45} step={0.5} value={at.size} onChange={(e) => move(k, { size: +e.target.value })} /></div>
        <div><label htmlFor="pl-turn">{w.turn}</label><input id="pl-turn" type="range" min={-45} max={45} step={1} value={at.turn} onChange={(e) => move(k, { turn: +e.target.value })} /></div>
        <button type="button" className="btn" onClick={() => move(k, PLACE_START[k])}><RotateCcw size={16} /> {w.reset}</button><p className="hint">{w.keysHint}</p><div><Submit>{w.save}</Submit></div></div></div></section>;
}
