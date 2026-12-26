"use client";
import { useRef, useState } from "react";
import { ActionForm, Submit } from "./client";
import { fillSms, smsParts } from "@/lib/sms-count";
import type { FormState } from "@/lib/core";

/** A group to send to. days: how many there are for each "who asked" choice (families who enquired). ideas: messages to start from. */
export type SmsGroup = { id: string; label: string; n: number; section?: string; days?: Record<string, number>; ideas?: { label: string; text: string }[]; vars?: string[]; mark?: boolean };
export function SmsSend({ action, groups, start, school, left, since, w }: { action: (p: FormState, f: FormData) => Promise<FormState>; groups: SmsGroup[]; start: { to: string; text: string }; school: string; left: number; since?: Record<string, string>; w: Record<string, string> }) {
  const [to, setTo] = useState(start.to); const [text, setText] = useState(start.text); const [days, setDays] = useState("90"); const box = useRef<HTMLTextAreaElement>(null);
  const g = groups.find((x) => x.id === to) ?? groups[0]; const n = g?.days ? g.days[days] ?? 0 : g?.n ?? 0; const vars = g?.vars ?? ["{parent}", "{child}", "{balance}"];
  const sample = `${school}: ${fillSms(text, g?.days ? { parent: "Agnes", child: "Faraja", balance: "", school } : { parent: "Mary", child: "Chanda", balance: "K1,250.00", school })}`; const parts = smsParts(sample), need = parts * n;
  const put = (word: string) => { const el = box.current; const at = el?.selectionStart ?? text.length; const next = `${text.slice(0, at)}${word}${text.slice(el?.selectionEnd ?? at)}`; setText(next); requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + word.length, at + word.length); }); };
  const sections = groups.reduce<{ name: string; items: SmsGroup[] }[]>((out, x) => { const name = x.section ?? ""; const last = out.at(-1); if (last && last.name === name) last.items.push(x); else out.push({ name, items: [x] }); return out; }, []);
  const option = (x: SmsGroup) => <option key={x.id} value={x.id}>{x.label} ({x.days ? x.days[days] ?? 0 : x.n})</option>;
  return <ActionForm action={action} className="stack" resetOnOk><div className="fields"><div><label htmlFor="sms-to">{w.to}</label><select id="sms-to" name="to" value={to} onChange={(e) => setTo(e.target.value)}>{sections.map((s) => (s.name ? <optgroup key={s.name} label={s.name}>{s.items.map(option)}</optgroup> : s.items.map(option)))}</select></div>
    {g?.days && since && <div><label htmlFor="sms-since">{w.since}</label><select id="sms-since" name="since" value={days} onChange={(e) => setDays(e.target.value)}>{Object.entries(since).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>}</div>
    {!!g?.ideas?.length && <div className="row" style={{ flexWrap: "wrap" }}><span className="small muted">{w.ideas}</span>{g.ideas.map((x) => <button key={x.label} type="button" className="btn slim" onClick={() => setText(x.text)}>{x.label}</button>)}</div>}
    <div><label htmlFor="sms-text">{w.message}</label><textarea id="sms-text" ref={box} name="message" rows={4} maxLength={700} value={text} onChange={(e) => setText(e.target.value)} required /><div className="row" style={{ marginTop: ".4rem" }}><span className="small muted">{w.insert}</span>{vars.map((x) => <button key={x} type="button" className="btn slim" onClick={() => put(x)}>{w[x]}</button>)}</div></div>
    <div className="sms-preview"><span className="small muted">{g?.days ? w.previewOne : w.preview}</span><p>{sample}</p><span className="small muted">{sample.length} {w.chars} · {parts} {w[parts === 1 ? "part" : "parts"]} {w.each}</span></div>
    {g?.mark && <label className="check"><input type="checkbox" name="mark" defaultChecked /> {w.mark}</label>}
    <p className={need > left ? "note bad" : "small"}>{w.uses} <b>{need}</b> {w.of} <b>{left}</b> {w.left}{need > left && ` ${w.short}`}</p><div><Submit>{w.send}</Submit></div></ActionForm>;
}
