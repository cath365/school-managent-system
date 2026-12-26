import { and, desc, eq, like, ne } from "drizzle-orm";
import { s } from "@/db";
import { buyDesign } from "@/app/actions/designs";
import { payPurchaseByCard, payPurchaseByPhone } from "@/app/actions/momo";
import { PayNow } from "@/components/pay-now";
import { payNowFor, payNowWords } from "@/lib/purchases";
import { saveSmsAuto, sendSmsNow } from "@/app/actions/sms";
import { ActionForm, Submit } from "@/components/client";
import { SmsSend, type SmsGroup } from "@/components/sms-send";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoment, fmtMoney } from "@/lib/format";
import { PROVIDERS, ownerAccounts, type Provider } from "@/lib/momo";
import { guard } from "@/lib/nav";
import { OWNER, smsAuto, smsFamilies, smsLeft, smsMode, smsProspects, staffPhones } from "@/lib/sms";
import { PROSPECT_DAYS, PROSPECT_GROUPS, PROSPECT_IDEAS, mayFollowUp, prospectsIn, type ProspectGroup } from "@/lib/prospects";
import { SMS_PACKS, smsPrices } from "@/lib/sms-count";
export const metadata = { title: "SMS" };
export default async function Sms({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const ctx = await requireSchool(guard("sms")); const { t, db, sid } = ctx; const q = await searchParams; const admin = ctx.role === "admin"; const mode = smsMode();
  const [left, families, staff, classes, log, [waiting], accounts, prospects] = await Promise.all([smsLeft(db, sid), smsFamilies(ctx), staffPhones(ctx), db.select({ id: s.classes.id, name: s.classes.name }).from(s.classes).where(eq(s.classes.schoolId, sid)).orderBy(s.classes.level, s.classes.name), db.select().from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, sid), ne(s.smsMessages.kind, OWNER))).orderBy(desc(s.smsMessages.createdAt)).limit(40), db.select({ item: s.designPurchases.item }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, sid), eq(s.designPurchases.status, "pending"), like(s.designPurchases.item, "sms-%"))), ownerAccounts(db), mayFollowUp(ctx) ? smsProspects(ctx) : null]);
  const packs = SMS_PACKS.map((n) => `sms-${n}`); const now = admin ? await payNowFor(ctx, packs) : null; const direct = !!now && !waiting && (now.networks.length > 0 || now.card); const nw = payNowWords(t);
  const has = (p: { phone: string | null }) => !!p.phone; const groups = [{ id: "parents", label: t("All parents"), n: families.filter(has).length }, { id: "owing", label: t("Parents who still owe fees"), n: families.filter((p) => has(p) && p.balance > 0.004).length }, ...classes.map((c) => ({ id: `class:${c.id}`, label: `${t("Parents of")} ${c.name}`, n: families.filter((p) => has(p) && p.classes.has(c.id)).length })), { id: "staff", label: t("All staff"), n: staff.filter(has).length }];
  const asked = t("Families who enquired or applied"); const mine = t("Your school's families and staff");
  const follow: SmsGroup[] = prospects ? (Object.keys(PROSPECT_GROUPS) as ProspectGroup[]).map((k) => { const days = Object.fromEntries(Object.keys(PROSPECT_DAYS).map((d) => [d, prospectsIn(prospects, k, Number(d)).length]));
    return { id: `p:${k}`, label: t(PROSPECT_GROUPS[k]), n: days["90"], section: asked, days, vars: k === "applied" || k === "admitted" ? ["{parent}", "{child}"] : ["{parent}"], mark: k.startsWith("enquired"), ideas: PROSPECT_IDEAS.filter((x) => x.for.includes(k)).map((x) => ({ label: t(x.label), text: t(x.text) })) }; }) : [];
  const all: SmsGroup[] = [...groups.map((x) => ({ ...x, ...(follow.length && { section: mine }) })), ...follow];
  const owing = q.to === "owing"; const prices = smsPrices(ctx.platform.designPrices.sms, ctx.platform.currency); const auto = smsAuto(ctx.school.sms); const pay = accounts.filter((a) => a.numbers);
  const status: Record<string, string> = { queued: "Sending", sent: "Sent", failed: "Not sent", practice: "Practice" }; const kinds: Record<string, string> = { manual: "Message", absence: "Absence", receipt: "Receipt", reminder: "Fee reminder", login: "Login", followup: "Follow-up" };
  return <><Head title={t("SMS")} /><p className="muted">{t("Text messages reach every parent's phone, even a simple one without internet.")}</p>
    {mode !== "live" && <p className="note">{t(mode === "practice" ? "Practice mode: messages are recorded here but not sent." : "Sending SMS isn't switched on yet. Please contact us.")}</p>}
    <div className="tiles"><div className={`tile ${left > 20 ? "green" : "coral"}`}><b>{Math.max(0, left)}</b><span>{t("SMS left")}</span><small>{t("One SMS is up to 160 letters")}</small></div></div>
    <div className="grid-2"><section className="card stack"><h2>{t("Send a message")}</h2><SmsSend action={sendSmsNow} groups={all} school={ctx.school.name} left={left} since={Object.fromEntries(Object.entries(PROSPECT_DAYS).map(([k, v]) => [k, t(v)]))} start={{ to: owing ? "owing" : all.some((x) => x.id === q.to) ? q.to! : "parents", text: owing ? t("Dear {parent}, {child} still owes {balance} in school fees. Please pay at your earliest convenience. Thank you.") : "" }}
      w={{ to: t("Send to"), message: t("Message"), insert: t("Add:"), "{parent}": t("Parent's name"), "{child}": t("Child's name"), "{balance}": t("Fees owed"), preview: t("The first parent receives:"), previewOne: t("For example, a parent receives:"), since: t("Who asked"), ideas: t("Start from:"), mark: t("Mark these enquiries as contacted"), chars: t("letters"), part: t("SMS"), parts: t("SMS"), each: t("each"), uses: t("This uses"), of: t("of your"), left: t("SMS."), short: t("Buy more below first."), send: t("Send") }} /></section>
      <div className="stack">{admin && <section className="card stack-s"><h2>{t("Messages that go by themselves")}</h2><ActionForm action={saveSmsAuto}><label className="check"><input type="checkbox" name="absence" defaultChecked={auto.absence} /> {t("Tell parents when their child is marked absent")}</label><label className="check"><input type="checkbox" name="receipts" defaultChecked={auto.receipts} /> {t("Send parents a receipt when fees are paid")}</label><div><Submit className="btn">{t("Save")}</Submit></div></ActionForm></section>}
        {admin && <section className="card stack-s" id="buy"><h2>{t("Buy SMS")}</h2>
          {direct && <PayNow data={now!} phone={payPurchaseByPhone} card={payPurchaseByCard} item={packs[0]} choices={SMS_PACKS.map((n) => ({ id: `sms-${n}`, label: `${n} SMS, ${fmtMoney(prices[n], ctx.platform.currency)}` }))} back="/app/sms" w={{ ...nw, what: t("Bundle") }} />}
          {direct && <h3>{nw.other}</h3>}
          {waiting ? <p className="note">{t("We are checking your payment. The SMS are added as soon as it is confirmed.")}</p> : <ActionForm action={buyDesign} resetOnOk><div><label htmlFor="sms-pack">{t("Bundle")}</label><select id="sms-pack" name="item">{SMS_PACKS.map((n) => <option key={n} value={`sms-${n}`}>{n} SMS, {fmtMoney(prices[n], ctx.platform.currency)}</option>)}</select></div><p className="small">{t("Send the money to one of these numbers, then type in the transaction number here.")}</p>{pay.length > 0 && <dl className="facts">{pay.map((a) => <div key={a.id}><dt>{t(PROVIDERS[a.provider as Provider].label)}</dt><dd>{a.numbers}</dd></div>)}</dl>}{ctx.platform.paymentInstructions && <p className="pre small">{ctx.platform.paymentInstructions}</p>}<div><label htmlFor="sms-ref">{t("Payment reference")}<span className="req" aria-hidden> *</span></label><input id="sms-ref" name="reference" required maxLength={100} /></div><div><Submit>{t("Send payment details")}</Submit></div></ActionForm>}</section>}</div></div>
    <section className="card flush"><h2>{t("Sent messages")}</h2><Table head={[t("When"), t("To"), t("Message"), t("Type"), { num: t("SMS") }, t("Status")]} empty={t("No messages yet.")} rows={log.map((m) => [fmtMoment(m.createdAt, ctx.tz, ctx.lang), m.to, <span key="b" className="clip">{m.body}</span>, t(kinds[m.kind] ?? m.kind), m.parts, <span key="s"><Badge value={m.status === "failed" ? "failed" : m.status === "queued" ? "pending" : "good"}>{t(status[m.status] ?? m.status)}</Badge>{m.error && <><br /><span className="small muted">{m.error}</span></>}</span>])} /></section></>;
}
