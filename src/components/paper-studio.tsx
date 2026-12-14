"use client";
import { memo, useDeferredValue, useState } from "react";
import { ActionForm, Submit } from "./client";
import { Certificate, type CertWords, type PaperSchool } from "./certificate";
import { ReportCard, type ReportData, type ReportWords } from "./report-card";
import type { FormState } from "@/lib/core";
import { PAPER_COLORS, type ReportStyle } from "@/lib/papers";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
type Named = Record<string, string>;

function Colors({ value, set, names, label }: { value: string; set: (x: string) => void; names: Named; label: string }) {
  return <fieldset className="plain"><legend className="label">{label}</legend><div className="swatches">{Object.entries(PAPER_COLORS).map(([k, c]) => <label key={k} title={names[k]}><input type="radio" name="color" value={k} checked={value === k} onChange={() => set(k)} /><span style={{ background: `linear-gradient(135deg, ${c.main} 55%, ${c.deep} 56%)` }} /><span className="sr">{names[k]}</span></label>)}</div></fieldset>;
}
const Small = memo(Certificate); const SmallReport = memo(ReportCard);

export type CertRow = { id?: string; name: string; heading: string; body: string; signatory: string; signatory2: string; template: string; color: string };
type CertStudioProps = { action: Action; row: CertRow; school: PaperSchool; vars: Record<string, string>; words: CertWords; templates: Named; about: Named; colors: Named; wording: { key: string; name: string; heading: string; body: string; template: string }[]; t: Named; cancel: string };
/** Choose wording, design and colour, and see the certificate change straight away. */
export function CertStudio({ action, row, school, vars, words, templates, about, colors, wording, t, cancel }: CertStudioProps) {
  const [v, setV] = useState(row); const up = (x: Partial<CertRow>) => setV((o) => ({ ...o, ...x })); const seen = useDeferredValue(v); const [few] = useState({ heading: row.heading, body: row.body, signs: [t.sample1] });
  const text = (k: "name" | "heading" | "signatory" | "signatory2", label: string, required = false, hint?: string) => <div><label htmlFor={`f-${k}`}>{label}{required && <span className="req" aria-hidden> *</span>}</label><input id={`f-${k}`} name={k} value={v[k]} maxLength={120} required={required} onChange={(e) => up({ [k]: e.target.value })} />{hint && <p className="hint">{hint}</p>}</div>;
  return <ActionForm action={action} className="studio"><input type="hidden" name="_res" value="certificates" /><input type="hidden" name="_id" value={row.id ?? ""} />
    <div className="stack"><section className="card stack"><h2>{t.words}</h2>
      <div><label htmlFor="start">{t.start}</label><select id="start" value="" onChange={(e) => { const x = wording.find((y) => y.key === e.target.value); if (x) up({ name: x.name, heading: x.heading, body: x.body, template: x.template }); }}><option value="">{t.choose}</option>{wording.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></div>
      {text("heading", t.heading, true)}
      <div><label htmlFor="f-body">{t.body}<span className="req" aria-hidden> *</span></label><textarea id="f-body" name="body" value={v.body} required rows={6} onChange={(e) => up({ body: e.target.value })} /><p className="hint">{t.bodyHint}</p></div>
      <div className="fields">{text("signatory", t.sign1)}{text("signatory2", t.sign2)}</div>{text("name", t.name, true, t.nameHint)}</section>
      <div className="row"><Submit>{t.save}</Submit><a className="btn" href={cancel}>{t.cancel}</a></div></div>
    <div className="stack"><Certificate template={seen.template} color={seen.color} school={school} heading={seen.heading} body={seen.body} signs={[seen.signatory, seen.signatory2]} vars={vars} w={words} />
      <section className="card stack"><Colors value={v.color} set={(color) => up({ color })} names={colors} label={t.color} />
        <fieldset className="plain"><legend className="label">{t.design}</legend><div className="designs">{Object.keys(templates).map((k) => <label key={k} className={`design ${v.template === k ? "on" : ""}`}><input className="sr" type="radio" name="template" value={k} checked={v.template === k} onChange={() => up({ template: k })} /><span className="thumb" aria-hidden><Small template={k} color={seen.color} school={school} heading={few.heading} body={few.body} signs={few.signs} vars={vars} w={words} /></span><b>{templates[k]}</b><small>{about[k]}</small></label>)}</div></fieldset></section></div>
  </ActionForm>;
}

type ReportStudioProps = { action: Action; look: { template: string; color: string; parts: Record<string, boolean> }; school: PaperSchool; d: ReportData; words: ReportWords; templates: Named; about: Named; colors: Named; parts: Named; t: Named };
export function ReportStudio({ action, look, school, d, words, templates, about, colors, parts, t }: ReportStudioProps) {
  const [v, setV] = useState(look); const seen: ReportStyle = useDeferredValue(v);
  return <ActionForm action={action} className="studio">
    <div className="stack"><section className="card stack"><Colors value={v.color} set={(color) => setV((o) => ({ ...o, color }))} names={colors} label={t.color} />
      <fieldset className="plain"><legend className="label">{t.design}</legend><div className="designs">{Object.keys(templates).map((k) => <label key={k} className={`design ${v.template === k ? "on" : ""}`}><input className="sr" type="radio" name="template" value={k} checked={v.template === k} onChange={() => setV((o) => ({ ...o, template: k }))} /><span className="thumb tall" aria-hidden><SmallReport look={{ template: k, color: seen.color }} school={school} d={d} w={words} /></span><b>{templates[k]}</b><small>{about[k]}</small></label>)}</div></fieldset></section>
      <section className="card stack-s"><fieldset className="plain"><legend className="label">{t.show}</legend>{Object.keys(parts).map((k) => <label key={k} className="check"><input type="checkbox" name={`part_${k}`} checked={v.parts[k]} onChange={(e) => { const on = e.target.checked; setV((o) => ({ ...o, parts: { ...o.parts, [k]: on } })); }} /> {parts[k]}</label>)}</fieldset></section>
      <div className="row"><Submit>{t.save}</Submit></div></div>
    <div className="stack"><p className="muted small">{t.example}</p><ReportCard look={seen} school={school} d={d} w={words} /></div>
  </ActionForm>;
}
