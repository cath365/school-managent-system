"use client";
import { memo, useDeferredValue, useState, type ReactNode } from "react";
import { ActionForm, Submit } from "./client";
import { ByHand } from "./by-hand";
import { PayWindow, canPayNow, type PayNowWords } from "./pay-now";
import type { PayNowData } from "@/lib/purchases";
import { Certificate, type CertWords, type PaperSchool } from "./certificate";
import { ReportCard, type ReportData, type ReportWords } from "./report-card";
import type { FormState } from "@/lib/core";
import { PAPER_COLORS, markOnly, type CertOptions, type ReportStyle } from "@/lib/papers";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
type Named = Record<string, string>;

function Colors({ value, set, names, label }: { value: string; set: (x: string) => void; names: Named; label: string }) {
  return <fieldset className="plain"><legend className="label">{label}</legend><div className="swatches">{Object.entries(PAPER_COLORS).map(([k, c]) => <label key={k} title={names[k]}><input type="radio" name="color" value={k} checked={value === k} onChange={() => set(k)} /><span style={{ background: `linear-gradient(135deg, ${c.main} 55%, ${c.deep} 56%)` }} /><span className="sr">{names[k]}</span></label>)}</div></fieldset>;
}
const Small = memo(Certificate); const SmallReport = memo(ReportCard);

export type CertRow = { id?: string; name: string; heading: string; body: string; signatory: string; signatory2: string; template: string; color: string; options: CertOptions };
export type Shop = { prices: Record<string, number>; pack: number; owned: string[]; waiting: string[]; pay: { label: string; numbers: string; name: string }[]; howToPay: string; now?: { data: PayNowData; phone: Action; card: Action; w: PayNowWords; back: string } };
type CertStudioProps = { action: Action; buy: Action; upload: (f: FormData) => Promise<{ id?: string; error?: string }>; row: CertRow; school: PaperSchool; vars: Record<string, string>; words: CertWords; templates: Named; about: Named; premium: { key: string; label: string; about: string; color: string }[]; colors: Named; metals: Named; letters: Named; wording: { key: string; name: string; heading: string; body: string; template: string }[]; t: Named; cancel: string; shop: Shop; money: Named; marks: { looks: Named; sizes: Named } };

/** Phone photos are large: a copy is made small enough to send. Signatures and stamps keep their see-through background. */
async function shrink(file: File, width: number, keepClear: boolean): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try { const img = new Image(); img.src = url; await img.decode(); const k = Math.min(1, width / img.naturalWidth, width / img.naturalHeight); const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); const g = c.getContext("2d")!; if (!keepClear) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, c.width, c.height); return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), keepClear ? "image/png" : "image/jpeg", 0.86)); }
  finally { URL.revokeObjectURL(url); }
}
function Picture({ value, set, label, hint, upload, t, clear, width }: { value?: string; set: (id?: string) => void; label: string; hint?: string; upload: CertStudioProps["upload"]; t: Named; clear: boolean; width: number }) {
  const [state, setState] = useState("");
  const pick = async (file?: File) => { if (!file) return; setState("busy"); try { const f = new FormData(); f.set("photo", new File([await shrink(file, width, clear)], clear ? "p.png" : "p.jpg", { type: clear ? "image/png" : "image/jpeg" })); const r = await upload(f); if (r.id) { set(r.id); setState(""); } else setState(r.error ?? t.photoBad); } catch { setState(t.photoBad); } };
  return <div className="se-photo small"><span className="label">{label}</span><label className="se-drop">{value ? <img src={`/files/${value}`} alt="" style={{ objectFit: "contain", background: "#fff" }} /> : <span>{t.choosePhoto}</span>}<input type="file" accept="image/*" aria-label={label} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />{state === "busy" && <i>{t.sending}</i>}</label>{value && <button type="button" className="link small" onClick={() => set(undefined)}>{t.removePhoto}</button>}{state && state !== "busy" && <p className="small" style={{ color: "var(--bad)" }} role="alert">{state}</p>}{hint && <p className="hint">{hint}</p>}</div>;
}
/** Choose wording, design and colour, see the certificate change straight away, buy a premium design and make it the school's own. */
export function CertStudio({ action, buy, upload, row, school, vars, words, templates, about, premium, colors, metals, letters, wording, t, cancel, shop, money, marks }: CertStudioProps) {
  const [v, setV] = useState(row); const up = (x: Partial<CertRow>) => setV((o) => ({ ...o, ...x })); const opt = (x: Partial<CertOptions>) => setV((o) => ({ ...o, options: { ...o.options, ...x } })); const seen = useDeferredValue(v); const [few] = useState({ heading: row.heading, body: row.body, signs: [t.sample1] });
  const prem = premium.find((p) => p.key === v.template); const owned = new Set(shop.owned); const mine = !prem || owned.has(v.template); const o = v.options; const sample = mine ? null : t.sampleMark;
  const text = (k: "name" | "heading" | "signatory" | "signatory2", label: string, required = false, hint?: string) => <div><label htmlFor={`f-${k}`}>{label}{required && <span className="req" aria-hidden> *</span>}</label><input id={`f-${k}`} name={k} value={v[k]} maxLength={120} required={required} onChange={(e) => up({ [k]: e.target.value })} />{hint && <p className="hint">{hint}</p>}</div>;
  const pick = (k: string, color?: string) => up({ template: k, ...(color && !premium.some((p) => p.key === v.template) ? { color } : {}) });
  const card = (k: string, label: string, sub: string, tag?: ReactNode) => <label key={k} className={`design ${v.template === k ? "on" : ""}`} onClick={(e) => { if (e.detail > 0 && premium.some((p) => p.key === k) && !owned.has(k) && payable(k)) setBuying({ id: k, start: "look" }); }}><input className="sr" type="radio" name="template" value={k} checked={v.template === k} onChange={() => pick(k, premium.find((p) => p.key === k)?.color)} /><span className="thumb" aria-hidden><Small template={k} color={k === v.template ? seen.color : premium.find((p) => p.key === k)?.color ?? seen.color} school={school} heading={few.heading} body={few.body} signs={few.signs} vars={vars} photo={k === "portrait" ? school.logo : null} w={words} options={k === v.template ? seen.options : null} /></span><b>{label}</b>{tag}<small>{sub}</small></label>;
  const select = (k: keyof CertOptions, label: string, list: Named, none?: string) => <div><label htmlFor={`o-${k}`}>{label}</label><select id={`o-${k}`} value={(o[k] as string) ?? ""} onChange={(e) => opt({ [k]: e.target.value || undefined })}>{none !== undefined && <option value="">{none}</option>}{Object.entries(list).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></div>;
  const left = Object.keys(shop.prices).length - shop.owned.length;
  const [buying, setBuying] = useState<{ id: string; start: "look" | "pay" } | null>(null); const bought = premium.find((p) => p.key === buying?.id);
  const payable = (k: string) => !!shop.now && canPayNow(shop.now.data) && !shop.waiting.includes(k) && !shop.waiting.includes("all");
  const item = buying && { id: buying.id, label: bought?.label ?? t.all, price: money[buying.id] };
  return <div className="stack">
    {prem && !mine && <section className="card stack buy" id="buy"><div className="row between"><div><span className="badge warn">{t.premium}</span><h2 style={{ marginTop: ".4rem" }}>{prem.label}: {money[prem.key]}</h2><p className="muted small">{t.buyOnce}</p></div>{left > 1 && <p className="pack"><b>{t.all}: {money.all}</b><br /><span className="small muted">{t.allSave}</span></p>}</div>
      {payable(prem.key) && <div className="row"><button type="button" className="btn primary big" onClick={() => setBuying({ id: prem.key, start: "pay" })}>{shop.now!.w.pay} {money[prem.key]}</button><span className="muted small">{shop.now!.w.how}</span></div>}
      {shop.waiting.includes(prem.key) || shop.waiting.includes("all") ? <p className="note">{t.checking}</p> : <ByHand fold={payable(prem.key)} label={shop.now?.w.other ?? ""}><ActionForm action={buy} resetOnOk><p>{t.payHow}</p>{shop.pay.length > 0 && <dl className="facts">{shop.pay.map((p) => <div key={p.label}><dt>{p.label}</dt><dd>{p.numbers}{p.name && <><br /><span className="muted small">{p.name}</span></>}</dd></div>)}</dl>}{shop.howToPay && <p className="pre small">{shop.howToPay}</p>}
        <div className="fields"><div><label htmlFor="b-item">{t.buyWhat}</label><select id="b-item" name="item" defaultValue={prem.key}><option value={prem.key}>{prem.label}, {money[prem.key]}</option>{left > 1 && <option value="all">{t.all}, {money.all}</option>}</select></div><div><label htmlFor="b-ref">{t.reference}<span className="req" aria-hidden> *</span></label><input id="b-ref" name="reference" required maxLength={100} /><p className="hint">{t.referenceHint}</p></div><div><label htmlFor="b-proof">{t.proof}</label><input id="b-proof" type="file" name="proof" accept="image/*,application/pdf" /></div></div><div><Submit>{t.send}</Submit></div></ActionForm></ByHand>}</section>}
    {item && shop.now && <PayWindow key={item.id} item={item} start={buying!.start} close={() => setBuying(null)} data={shop.now.data} phone={shop.now.phone} card={shop.now.card} w={shop.now.w} back={shop.now.back.endsWith("/new") && prem ? `${shop.now.back}?design=${prem.key}` : shop.now.back}
      picture={bought && <><Certificate template={bought.key} color={bought.color} school={school} heading={few.heading} body={few.body} signs={few.signs} vars={vars} photo={bought.key === "portrait" ? school.logo : null} w={words} options={null} sample={t.sampleMark} /><p className="muted small">{bought.about}. {t.buyOnce}</p></>}
      more={left > 1 && <button type="button" className="link small" onClick={() => setBuying({ id: "all", start: "pay" })}>{t.all}: {money.all}</button>} />}
    <ActionForm action={action} className="studio"><input type="hidden" name="_res" value="certificates" /><input type="hidden" name="_id" value={row.id ?? ""} /><input type="hidden" name="options" value={JSON.stringify(prem ? o : markOnly(o))} />
    <div className="stack"><section className="card stack"><h2>{t.words}</h2>
      <div><label htmlFor="start">{t.start}</label><select id="start" value="" onChange={(e) => { const x = wording.find((y) => y.key === e.target.value); if (x) up({ name: x.name, heading: x.heading, body: x.body, ...(prem ? {} : { template: x.template }) }); }}><option value="">{t.choose}</option>{wording.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></div>
      {text("heading", t.heading, true)}
      <div><label htmlFor="f-body">{t.body}<span className="req" aria-hidden> *</span></label><textarea id="f-body" name="body" value={v.body} required rows={6} onChange={(e) => up({ body: e.target.value })} /><p className="hint">{t.bodyHint}</p></div>
      <div className="fields">{text("signatory", t.sign1)}{text("signatory2", t.sign2)}</div>{text("name", t.name, true, t.nameHint)}</section>
      {prem ? <section className="card stack" id="own"><h2>{t.makeOwn}</h2><p className="muted small">{t.makeOwnHint}</p>
        <div className="fields"><div><label htmlFor="o-main">{t.ownColour}</label><div className="row"><input id="o-main" type="color" value={o.main ?? "#17386b"} onChange={(e) => opt({ main: e.target.value })} style={{ width: 64, padding: 4 }} />{o.main && <button type="button" className="link small" onClick={() => opt({ main: undefined })}>{t.useList}</button>}</div></div>{v.template !== "rainbow" && v.template !== "own" && select("metal", t.metal, metals)}{select("head", t.headLetters, letters, t.asDesigned)}{select("name", t.nameLetters, letters, t.asDesigned)}{v.template !== "own" && v.template !== "portrait" && select("logo", t.logoSize, { small: t.small, large: t.large, none: t.noLogo }, t.normal)}</div>
        <label className="check"><input type="checkbox" checked={!!o.number} onChange={(e) => opt({ number: e.target.checked || undefined })} /> {t.number}</label>
        <div className="row" style={{ alignItems: "start", gap: "1rem" }}><Picture value={o.sign1} set={(x) => opt({ sign1: x })} label={t.sig1} hint={t.sigHint} upload={upload} t={t} clear width={900} /><Picture value={o.sign2} set={(x) => opt({ sign2: x })} label={t.sig2} upload={upload} t={t} clear width={900} /><Picture value={o.stamp} set={(x) => opt({ stamp: x })} label={t.stamp} hint={t.stampHint} upload={upload} t={t} clear width={700} /></div>
        {v.template === "own" && <div className="stack-s"><Picture value={o.back} set={(x) => opt({ back: x })} label={t.back} hint={t.backHint} upload={upload} t={t} clear={false} width={3500} /><div className="fields"><div><label htmlFor="o-top">{t.top}</label><input id="o-top" type="range" min={4} max={45} value={o.top ?? 18} onChange={(e) => opt({ top: Number(e.target.value) })} /></div><label className="check"><input type="checkbox" checked={!!o.light} onChange={(e) => opt({ light: e.target.checked || undefined })} /> {t.light}</label></div></div>}</section>
        : <p className="note small">{t.ownOnlyPremium}</p>}
      <MarkPicker on={!!o.mark} look={o.markLook ?? "faint"} size={o.markSize ?? "medium"} set={(x) => opt({ mark: x.on === undefined ? o.mark : x.on || undefined, ...(x.look && { markLook: x.look }), ...(x.size && { markSize: x.size }) })} marks={marks} t={t} logo={!!school.logo} />
      <div className="row"><Submit>{t.save}</Submit><a className="btn" href={cancel}>{t.cancel}</a></div>{!mine && <p className="small muted">{t.saveSample}</p>}</div>
    <div className="stack"><Certificate template={seen.template} color={seen.color} school={school} heading={seen.heading} body={seen.body} signs={[seen.signatory, seen.signatory2]} vars={vars} photo={seen.template === "portrait" ? school.logo : null} w={words} options={seen.options} sample={sample} />
      <section className="card stack"><Colors value={v.color} set={(color) => up({ color })} names={colors} label={t.color} />
        <fieldset className="plain"><legend className="label">{t.premiumDesigns}</legend><p className="hint" style={{ marginTop: 0 }}>{t.premiumHint}</p><div className="designs">{premium.map((p) => card(p.key, p.label, p.about, <span className={`badge ${owned.has(p.key) ? "good" : "warn"}`}>{owned.has(p.key) ? t.yours : shop.waiting.includes(p.key) || shop.waiting.includes("all") ? t.checkingShort : money[p.key]}</span>))}</div></fieldset>
        <fieldset className="plain"><legend className="label">{t.freeDesigns}</legend><div className="designs">{Object.keys(templates).map((k) => card(k, templates[k], about[k], <span className="badge">{t.free}</span>))}</div></fieldset></section></div>
  </ActionForm></div>;
}

/** Turn the logo watermark on, and choose how strong and how big it is. */
function MarkPicker({ on, look, size, set, marks, t, logo, names }: { on: boolean; look: string; size: string; set: (x: { on?: boolean; look?: string; size?: string }) => void; marks: { looks: Named; sizes: Named }; t: Named; logo: boolean; names?: boolean }) {
  const pick = (k: "look" | "size", label: string, list: Named, value: string) => <div><label htmlFor={`m-${k}`}>{label}</label><select id={`m-${k}`} name={names ? `mark_${k}` : undefined} value={value} onChange={(e) => set({ [k]: e.target.value })}>{Object.entries(list).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></div>;
  return <section className="card stack-s"><h2>{t.markTitle}</h2><label className="check"><input type="checkbox" name={names ? "part_watermark" : undefined} checked={on} onChange={(e) => set({ on: e.target.checked })} /> {t.mark}</label>
    {on && <div className="fields">{pick("look", t.markLook, marks.looks, look)}{pick("size", t.markSize, marks.sizes, size)}</div>}{on && !logo && <p className="hint">{t.markNoLogo}</p>}</section>;
}
type ReportStudioProps = { action: Action; look: { template: string; color: string; parts: Record<string, boolean>; markLook: string; markSize: string }; school: PaperSchool; d: ReportData; words: ReportWords; templates: Named; about: Named; colors: Named; parts: Named; t: Named; marks: { looks: Named; sizes: Named } };
export function ReportStudio({ action, look, school, d, words, templates, about, colors, parts, t, marks }: ReportStudioProps) {
  const [v, setV] = useState(look); const seen: ReportStyle = useDeferredValue(v);
  return <ActionForm action={action} className="studio">
    <div className="stack"><section className="card stack"><Colors value={v.color} set={(color) => setV((o) => ({ ...o, color }))} names={colors} label={t.color} />
      <fieldset className="plain"><legend className="label">{t.design}</legend><div className="designs">{Object.keys(templates).map((k) => <label key={k} className={`design ${v.template === k ? "on" : ""}`}><input className="sr" type="radio" name="template" value={k} checked={v.template === k} onChange={() => setV((o) => ({ ...o, template: k }))} /><span className="thumb tall" aria-hidden><SmallReport look={{ template: k, color: seen.color }} school={school} d={d} w={words} /></span><b>{templates[k]}</b><small>{about[k]}</small></label>)}</div></fieldset></section>
      <section className="card stack-s"><fieldset className="plain"><legend className="label">{t.show}</legend>{Object.keys(parts).filter((k) => k !== "watermark").map((k) => <label key={k} className="check"><input type="checkbox" name={`part_${k}`} checked={v.parts[k]} onChange={(e) => { const on = e.target.checked; setV((o) => ({ ...o, parts: { ...o.parts, [k]: on } })); }} /> {parts[k]}</label>)}</fieldset></section>
      <MarkPicker names on={!!v.parts.watermark} look={v.markLook} size={v.markSize} set={(x) => setV((o) => ({ ...o, ...(x.on !== undefined && { parts: { ...o.parts, watermark: x.on } }), ...(x.look && { markLook: x.look }), ...(x.size && { markSize: x.size }) }))} marks={marks} t={t} logo={!!school.logo} />
      <div className="row"><Submit>{t.save}</Submit></div></div>
    <div className="stack"><p className="muted small">{t.example}</p><ReportCard look={seen} school={school} d={d} w={words} /></div>
  </ActionForm>;
}
