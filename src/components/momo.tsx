import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Submit } from "@/components/client";
import { MomoWatch } from "@/components/momo-client";
import { Area, Badge, Input, Table } from "@/components/ui";
import { PROVIDERS, accountCurrency, businessName, hasKeys, pretendAllowed, type Account, type MomoRow } from "@/lib/momo";
import { fmtMoment, fmtMoney } from "@/lib/format";
import type { FormState } from "@/lib/core";

type T = (x: string) => string;
type Action = (prev: FormState, form: FormData) => Promise<FormState>;
export const momoWords = (t: T) => ({ waiting: t("Waiting for the payer to enter their PIN on the phone."), practice: t("Practice mode: answer here as if you were the phone."), pay: t("Pay"), decline: t("Turn down") });
const STATUS: Record<string, string> = { waiting: "Waiting", paid: "Paid", failed: "Did not go through" };

/** All a school sets up: its business name. Numbers for parents who send money by hand are optional. */
export function BusinessName({ account, suggest, action, t }: { account: Account | null; suggest: string; action: Action; t: T }) {
  const name = businessName(account);
  return <ActionForm action={action}>
    <div className="fields"><Input label={t("Business name")} name="businessName" defaultValue={name ?? suggest} maxLength={40} autoComplete="organization" hint={t("Parents see this name when they pay. 3 to 40 letters.")} /></div>
    <details open={!!account?.numbers || undefined}><summary>{t("Parents who send the money by hand (optional)")}</summary><div className="fields" style={{ marginTop: ".9rem" }}><Area label={t("Numbers parents can send money to")} name="numbers" defaultValue={account?.numbers ?? ""} hint={t("Parents see this on their invoices and can then send you the transaction code.")} /></div></details>
    {pretendAllowed() && <label className="check"><input type="checkbox" name="practice" defaultChecked={account?.provider === "practice"} /> {t("Practice mode: no real money moves.")}</label>}
    <div><Submit>{t("Save business name")}</Submit></div>
  </ActionForm>;
}

/** The platform owner's Bila account: a number schools send money to by hand, the keys for automatic requests, and schools' fees. */
export function OwnerMomo({ accounts, currency, action, practice, site, schools }: { accounts: Account[]; currency: string; action: Action; practice: Action; site?: string; schools: { id: string; name: string; shown: string | null; got: number }[] }) {
  const a = accounts.find((x) => x.provider === "bila") ?? null; const set = PROVIDERS.bila; const auto = hasKeys(a); const takes = auto ? accountCurrency(a) : null; const fees = a?.settings.schoolFees === "on";
  const state = auto && a.live ? "Automatic payments on" : a?.numbers ? "Number shown to schools" : auto ? "Keys saved, not in use" : "Not set up";
  return <div className="stack"><section className="stack pay-service" id="pay-bila"><div className="row between"><h3>{set.label}</h3><Badge value={(auto && a.live) || a?.numbers ? "active" : "draft"}>{state}</Badge></div>
    {takes && takes !== currency && <p className="note warn">This account takes {takes}, but you charge schools in {currency}. Automatic payments stay off until both are the same.</p>}
    <ActionForm action={action}>
      <div className="fields"><Input label="Number schools send money to" name="number" type="tel" defaultValue={a?.numbers ?? ""} autoComplete="off" hint="Your phone, till or merchant number" /><Input label="Name on the account" name="receiveName" defaultValue={a?.settings.receiveName ?? ""} autoComplete="off" hint="So schools can check they are paying the right person" /></div>
      <details open={auto || undefined}><summary>Automatic payments (needs a merchant account)</summary><div className="stack" style={{ marginTop: ".9rem" }}><p className="muted small">{set.note} A request then comes to the school's phone, they enter their PIN, and what they paid for opens by itself: their time, a certificate design, the date stamp or SMS.</p>
        <div className="fields">{set.settings.map((x) => { const kept = !!x.secret && !!a?.settings[x.key]; return <Input key={x.key} label={x.label} name={`set_${x.key}`} type={x.secret ? "password" : "text"} autoComplete="off" defaultValue={x.secret ? "" : a?.settings[x.key] ?? ""} placeholder={kept ? "Saved. Leave empty to keep it." : undefined} hint={x.hint} />; })}</div>
        {site && <p className="hint">Webhook address to add in your Bila dashboard: <code>{`${site}/momo/bila`}</code>. Then paste its signing secret above. The calls to Bila go through the payment relay when BILA_RELAY_URL is set on Vercel.</p>}
        <label className="check"><input type="checkbox" name="live" defaultChecked={!!a?.live} /> Real payments <span className="muted small">Leave unticked while you test. Schools see automatic payments only when this is ticked.</span></label>
        <label className="check"><input type="checkbox" name="schoolFees" defaultChecked={fees} /> Let parents pay school fees through this account <span className="muted small">The money lands in your Bila wallet and you pay it on to each school. Bila's rules forbid taking payments for another business, so tick this only once Bila has agreed in writing.</span></label>
        {auto && <label className="check"><input type="checkbox" name="clear" /> Remove the saved keys</label>}</div></details>
      <div><Submit>Save mobile money</Submit></div></ActionForm></section>
    <section className="stack-s" id="school-names"><h3>School fees</h3><p className="muted small">{fees ? "Fees are open: parents of the schools below can pay from their phone." : "Fees are off: schools can give their name now, and parents can pay once you open it above."} Received is everything parents paid through Bila so far, before refunds. It belongs to the school.</p>
      <Table head={["School", "Name parents see", { num: "Received" }]} empty="No school has given its business name yet." rows={schools.map((x) => [<Link key="s" href={`/platform/schools/${x.id}`}>{x.name}</Link>, x.shown ?? "Not given", fmtMoney(x.got, "ZMW")])} /></section>
    {pretendAllowed() && <ActionForm action={practice}><label className="check"><input type="checkbox" name="practice" id="practice" defaultChecked={accounts.some((x) => x.provider === "practice")} /> Practice mode <span className="muted small">Only on your own computer: schools can try paying, and no real money moves.</span></label><div><Submit className="btn">Save practice mode</Submit></div></ActionForm>}</div>;
}

/** A list of requests and reported payments. Waiting requests keep checking themselves. */
export function MomoTable({ rows, t, tz, lang, follow, invoices, empty, extra }: { rows: MomoRow[]; t: T; tz: string; lang: string; follow: (m: MomoRow) => boolean; invoices?: Record<string, string>; empty: string; extra?: (m: MomoRow) => ReactNode }) {
  const words = momoWords(t);
  return <Table head={[t("Date"), t("Paid from"), ...(invoices ? [t("Invoice")] : []), { num: t("Amount") }, t("Status"), t("Details")]} empty={empty} rows={rows.map((m) => [
    fmtMoment(m.createdAt, tz, lang), <span key="p">{m.provider === "stripe" ? t("Card") : m.phone}<br /><span className="muted small">{m.userName}</span></span>,
    ...(invoices ? [m.invoiceId ? <Link key="i" href={`/app/invoices/${m.invoiceId}`}>{invoices[m.invoiceId] ?? t("Open")}</Link> : ""] : []),
    m.fee > 0 ? <span key="a">{fmtMoney(m.amount, m.currency)}<br /><span className="muted small">+ {fmtMoney(m.fee, m.currency)} {t("fee")}</span></span> : fmtMoney(m.amount, m.currency),
    <Badge key="s" value={m.status}>{m.provider === "manual" && m.status === "waiting" ? t("To be checked") : t(STATUS[m.status])}</Badge>,
    <div key="d" className="stack-s">{m.receipt && <span className="small">{t("Transaction")}: <b>{m.receipt}</b></span>}{m.message && <span className="small">{t(m.message)}</span>}
      {m.status === "waiting" && m.provider !== "manual" && follow(m) && <MomoWatch id={m.id} practice={m.provider === "practice"} card={m.provider === "stripe"} words={m.provider === "stripe" ? { ...words, waiting: t("Waiting for the card payment to finish.") } : words} />}{extra?.(m)}</div>,
  ])} />;
}
