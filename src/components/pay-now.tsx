"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionForm, Submit } from "./client";
import { MomoWatch } from "./momo-client";
import type { FormState } from "@/lib/core";
import type { PayNowData } from "@/lib/purchases";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
export type PayNowWords = Record<"how" | "howLong" | "practice" | "service" | "choose" | "phone" | "phoneHint" | "fee" | "named" | "card" | "cardHow" | "cardTest" | "failed" | "paid" | "waiting" | "look" | "pin" | "cardWaiting" | "again" | "pay" | "decline" | "other" | "tryIt" | "close" | "done", string>;
/** What is being paid for. fields are sent with the payment (for a purchase, its own id). choices are the lengths of time a plan can be paid for. */
export type PayItem = { id: string; label: string; price: string; fields?: Record<string, string>; choices?: { id: string; label: string; price: string }[]; choice?: string };
type Pay = { data: PayNowData; phone: Action; card?: Action; back: string; w: PayNowWords };

/** True when a school can pay the owner here and now. */
export const canPayNow = (data: PayNowData) => data.networks.length > 0 || !!data.card;

/** The payment window: what it is and its price, then the phone number, then the PIN on the phone, then "it is yours".
    With a picture it opens on the picture first. What is paid for opens by itself, with nobody to confirm it. */
export function PayWindow({ item, picture, more, start = "pay", close, data, phone, card, back, w }: Pay & { item: PayItem; picture?: ReactNode; more?: ReactNode; start?: "look" | "pay"; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null); const [step, setStep] = useState(picture ? start : "pay"); const [again, setAgain] = useState(""); const [pick, setPick] = useState(item.choice ?? item.choices?.[0]?.id ?? ""); const price = item.choices?.find((c) => c.id === pick)?.price ?? item.price;
  const [old] = useState(() => new Set(data.recent.filter((r) => r.status !== "waiting").map((r) => r.id))); // answered before this window was opened
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  const last = data.recent.find((r) => r.item === item.id && !old.has(r.id)); const waiting = last?.status === "waiting" && again !== last.id; const paid = last?.status === "paid";
  const hidden = Object.entries({ ...(item.fields ?? { item: item.id }), ...(item.choices && { cycle: pick }), back }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />); const many = data.networks.length > 1; const through = data.networks[0]?.id;
  return <dialog ref={box} className="pay-window" aria-labelledby="pay-title" onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }}><div className="stack">
    <div className="row between pay-top"><h2 id="pay-title">{item.label}</h2><button type="button" className="btn slim" onClick={() => box.current?.close()} aria-label={w.close}>✕</button></div>
    {paid ? <><p className="note good" role="status">{w.paid}</p><button type="button" className="btn primary big" onClick={() => box.current?.close()}>{w.done}</button></>
      : waiting ? <div className="stack-s">{last.provider !== "stripe" && <p className="look">{w.look}{last.phone && <b>{last.phone}</b>}</p>}<MomoWatch key={last.id} id={last.id} practice={last.provider === "practice"} card={last.provider === "stripe"} words={{ waiting: last.provider === "stripe" ? w.cardWaiting : w.waiting, practice: w.practice, pay: w.pay, decline: w.decline }} />{last.provider !== "stripe" && <p className="muted small">{w.pin}{last.provider === "bila" && ` ${w.named}`}</p>}<button type="button" className="link small again" onClick={() => setAgain(last.id)}>{w.again}</button></div>
      : step === "look" ? <>{picture}<button type="button" className="btn primary big" onClick={() => setStep("pay")}>{w.pay} {item.price}</button><div className="row between"><button type="button" className="link small" onClick={() => box.current?.close()}>{w.tryIt}</button>{more}</div></>
      : <>{item.choices && item.choices.length > 1 && <fieldset className="plain pay-choices"><legend className="label">{w.howLong}</legend>{item.choices.map((c) => <label key={c.id} className={pick === c.id ? "on" : ""}><input type="radio" name="pay-cycle" value={c.id} checked={pick === c.id} onChange={() => setPick(c.id)} /><span>{c.label}</span><b>{c.price}</b></label>)}</fieldset>}<p className="price">{price}</p>{data.practice && <p className="note small">{w.practice}</p>}
        {last?.status === "failed" && <p className="note bad small" role="alert"><b>{w.failed}.</b>{last.message && ` ${last.message}`}</p>}
        {data.networks.length > 0 && <ActionForm action={phone}>{hidden}{!many && <input type="hidden" name="network" value={through} />}
          {many && <div><label htmlFor="pay-network">{w.service}<span className="req" aria-hidden> *</span></label><select id="pay-network" name="network" required defaultValue=""><option value="">{w.choose}</option>{data.networks.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></div>}
          <div><label htmlFor="pay-phone">{w.phone}<span className="req" aria-hidden> *</span></label><input id="pay-phone" name="phone" type="tel" inputMode="tel" required autoFocus autoComplete="tel" defaultValue={data.phone} /><p className="hint">{w.phoneHint}{(through === "bila" || through === "lenco") && ` ${w.fee}`}</p></div>
          <Submit className="btn primary big">{`${w.pay} ${price}`}</Submit></ActionForm>}
        {data.card && card && <ActionForm action={card}>{hidden}<p className="muted small">{w.cardHow}</p>{data.cardTest && <p className="note small">{w.cardTest}</p>}<div><Submit className={data.networks.length ? "btn" : "btn primary"}>{w.card}</Submit></div></ActionForm>}</>}
  </div></dialog>;
}

/** What can be bought, each with its price and a Pay button that opens the payment window. */
export function PayNow({ items, ...pay }: Pay & { items: PayItem[] }) {
  const { data, w } = pay; const [open, setOpen] = useState(""); const item = items.find((x) => x.id === open); const last = data.recent[0];
  if (!canPayNow(data)) return null;
  return <div className="stack-s pay-now">
    {!item && last?.status === "waiting" && <MomoWatch key={last.id} id={last.id} practice={last.provider === "practice"} card={last.provider === "stripe"} words={{ waiting: last.provider === "stripe" ? w.cardWaiting : w.waiting, practice: w.practice, pay: w.pay, decline: w.decline }} />}
    {!item && last?.status === "paid" && <p className="note good small" role="status">{w.paid}</p>}
    {!item && last?.status === "failed" && <p className="note bad small"><b>{w.failed}.</b>{last.message && ` ${last.message}`}</p>}
    <ul className="pay-items">{items.map((x) => <li key={x.id} className="row between"><b>{x.label}</b><button type="button" className="btn primary" aria-label={`${w.pay} ${x.price}: ${x.label}`} onClick={() => setOpen(x.id)}>{w.pay} {x.price}</button></li>)}</ul>
    <p className="muted small">{w.how}</p>
    {item && <PayWindow key={item.id} item={item} close={() => setOpen("")} {...pay} />}
  </div>;
}

/** The Pay button on a plan. The window asks how long to pay for, then the number. */
export function PayPlan({ item, label, ...pay }: Pay & { item: PayItem; label: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="btn primary big" aria-label={`${label}: ${item.label}`} onClick={() => setOpen(true)}>{label}</button>{open && <PayWindow item={item} close={() => setOpen(false)} {...pay} />}</>;
}
