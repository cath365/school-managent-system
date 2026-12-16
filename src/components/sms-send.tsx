"use client";
import { useRef, useState } from "react";
import { ActionForm, Submit } from "./client";
import { fillSms, smsParts } from "@/lib/sms-count";
import type { FormState } from "@/lib/core";

type G = { id: string; label: string; n: number };
export function SmsSend({ action, groups, start, school, left, w }: { action: (p: FormState, f: FormData) => Promise<FormState>; groups: G[]; start: { to: string; text: string }; school: string; left: number; w: Record<string, string> }) {
  const [to, setTo] = useState(start.to); const [text, setText] = useState(start.text); const box = useRef<HTMLTextAreaElement>(null); const g = groups.find((x) => x.id === to) ?? groups[0];
  const sample = `${school}: ${fillSms(text, { parent: "Mary", child: "Chanda", balance: "K1,250.00", school })}`; const parts = smsParts(sample), need = parts * (g?.n ?? 0);
  const put = (word: string) => { const el = box.current; const at = el?.selectionStart ?? text.length; const next = `${text.slice(0, at)}${word}${text.slice(el?.selectionEnd ?? at)}`; setText(next); requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + word.length, at + word.length); }); };
  return <ActionForm action={action} className="stack" resetOnOk><div className="fields"><div><label htmlFor="sms-to">{w.to}</label><select id="sms-to" name="to" value={to} onChange={(e) => setTo(e.target.value)}>{groups.map((x) => <option key={x.id} value={x.id}>{x.label} ({x.n})</option>)}</select></div></div>
    <div><label htmlFor="sms-text">{w.message}</label><textarea id="sms-text" ref={box} name="message" rows={4} maxLength={700} value={text} onChange={(e) => setText(e.target.value)} required /><div className="row" style={{ marginTop: ".4rem" }}><span className="small muted">{w.insert}</span>{["{parent}", "{child}", "{balance}"].map((x) => <button key={x} type="button" className="btn slim" onClick={() => put(x)}>{w[x]}</button>)}</div></div>
    <div className="sms-preview"><span className="small muted">{w.preview}</span><p>{sample}</p><span className="small muted">{sample.length} {w.chars} · {parts} {w[parts === 1 ? "part" : "parts"]} {w.each}</span></div>
    <p className={need > left ? "note bad" : "small"}>{w.uses} <b>{need}</b> {w.of} <b>{left}</b> {w.left}{need > left && ` ${w.short}`}</p><div><Submit>{w.send}</Submit></div></ActionForm>;
}
