"use client";
import { useRef, useState } from "react";
import { Download, Printer } from "lucide-react";
import { ActionForm, Submit } from "./client";
import { DateStamp } from "./date-stamp";
import type { FormState } from "@/lib/core";
import { INKS, SHAPES, type Stamp } from "@/lib/stamp";

type W = Record<string, string>;
export function StampEditor({ start, day, ended, action, w, inks, shapes }: { start: Stamp; day: string; ended: boolean; action: (p: FormState, f: FormData) => Promise<FormState>; w: W; inks: W; shapes: W }) {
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
    <div className="stack"><section className="card stack stamp-see"><p className="muted small">{w.today}</p><div ref={big} className={`stamp-big ${ended ? "ended" : ""}`}><DateStamp s={v} day={day} />{ended && <b className="stamp-sample" aria-hidden>{w.sample}</b>}</div>{ended ? <p className="note">{w.ended}</p> : <><div className="row no-print"><button type="button" className="btn" onClick={download}><Download size={17} /> {w.download}</button><button type="button" className="btn" onClick={() => print()}><Printer size={17} /> {w.print}</button></div><p className="hint">{w.downloadHint}</p></>}</section></div>
  </ActionForm>;
}
