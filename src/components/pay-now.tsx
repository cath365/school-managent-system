"use client";
import { useState } from "react";
import { ActionForm, Submit } from "./client";
import { MomoWatch } from "./momo-client";
import type { FormState } from "@/lib/core";
import type { PayNowData } from "@/lib/purchases";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
export type PayNowWords = Record<"title" | "how" | "practice" | "service" | "choose" | "phone" | "send" | "card" | "cardHow" | "cardTest" | "what" | "failed" | "paid" | "waiting" | "cardWaiting" | "pay" | "decline" | "other", string>;

/** Pay the owner by phone or card for a design, the date stamp or SMS. What is paid for opens by itself, with nobody to confirm it. */
export function PayNow({ data, phone, card, item, choices, back, w }: { data: PayNowData; phone: Action; card: Action; item: string; choices?: { id: string; label: string }[]; back: string; w: PayNowWords }) {
  const [pick, setPick] = useState(item); const last = data.recent[0];
  if (!data.networks.length && !data.card) return null;
  const hidden = <><input type="hidden" name="item" value={pick} /><input type="hidden" name="back" value={back} /></>;
  return <div className="stack-s pay-now">
    <h3>{w.title}</h3><p className="muted small">{w.how}</p>
    {data.practice && <p className="note small">{w.practice}</p>}
    {choices && choices.length > 1 && <div><label htmlFor="pay-item">{w.what}</label><select id="pay-item" value={pick} onChange={(e) => setPick(e.target.value)}>{choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>}
    {last?.status === "waiting" && <MomoWatch key={last.id} id={last.id} practice={last.provider === "practice"} card={last.provider === "stripe"} words={{ waiting: last.provider === "stripe" ? w.cardWaiting : w.waiting, practice: w.practice, pay: w.pay, decline: w.decline }} />}
    {last?.status === "paid" && <p className="note good small" role="status">{w.paid}</p>}
    {last?.status === "failed" && <p className="note bad small">{w.failed}{last.message ? `: ${last.message}` : "."}</p>}
    {data.networks.length > 0 && <ActionForm action={phone} resetOnOk>{hidden}{data.networks.length === 1 && <input type="hidden" name="network" value={data.networks[0].id} />}
      <div className="fields">{data.networks.length > 1 && <div><label htmlFor="pay-network">{w.service}<span className="req" aria-hidden> *</span></label><select id="pay-network" name="network" required defaultValue=""><option value="">{w.choose}</option>{data.networks.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></div>}
        <div><label htmlFor="pay-phone">{w.phone}<span className="req" aria-hidden> *</span></label><input id="pay-phone" name="phone" type="tel" required autoComplete="tel" defaultValue={data.phone} /></div></div>
      <div><Submit>{w.send}</Submit></div></ActionForm>}
    {data.card && <ActionForm action={card}>{hidden}<p className="muted small">{w.cardHow}</p>{data.cardTest && <p className="note small">{w.cardTest}</p>}<div><Submit className={data.networks.length ? "btn" : "btn primary"}>{w.card}</Submit></div></ActionForm>}
  </div>;
}
