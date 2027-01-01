import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Submit } from "@/components/client";
import { MomoWatch } from "@/components/momo-client";
import { Area, Badge, Input, Select, Table } from "@/components/ui";
import { PROVIDERS, accountCurrency, businessName, hasKeys, pretendAllowed, type Account, type Merchant, type MomoRow } from "@/lib/momo";
import { NEEDS, PROVINCES, STAGES, unfinished } from "@/lib/merchants";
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

/** Where the school's fees are paid: its own balance at Bila. First the school's details, then a button to Bila's own pages, then the school's money. */
export function FeeBalance({ merchant, school, percent, platform, fresh, join, open, t }: { merchant: Merchant | null; school: { name: string; phone: string | null; address: string | null; city: string | null }; percent: number; platform: string; fresh: boolean; join: Action; open: Action; t: T }) {
  const go = (page: "visit" | "money", label: string, primary = true) => <ActionForm action={open}><input type="hidden" name="page" value={page} /><div><Submit className={primary ? "btn primary" : "btn"}>{label}</Submit></div></ActionForm>;
  const share = (n: number) => (n > 0 ? t("From each payment, {name} keeps {n}%. The rest is the school's.").replace("{name}", platform).replace("{n}", String(n)) : t("The whole payment goes to the school's balance."));
  if (!merchant) return <ActionForm action={join}><p className="muted small">{t("What parents pay goes straight to the school's own balance at Bila, and Bila pays it into the school's mobile money or bank account. Give these details, then the owner finishes on Bila's page with an ID and the school's papers. Bila checks them before parents can pay.")}</p><p className="small" id="share">{share(percent)} {t("Bila's small fee is added for the parent.")}</p>
    <div className="fields"><Select label={t("The school is")} name="type" options={{ business: t("Registered with PACRA"), individual: t("Not registered") }} defaultValue="business" />
      <Input label={t("Registered name, or the owner's full name")} name="legalName" required maxLength={120} hint={t("As on the PACRA certificate. If the school isn't registered: the name on the owner's NRC.")} />
      <Input label={t("The owner's mobile number")} name="ownerPhone" type="tel" required defaultValue={school.phone ?? ""} autoComplete="tel" />
      <Input label={t("TPIN")} name="tpin" inputMode="numeric" maxLength={12} hint={t("10 digits. Only for a registered school.")} /><Input label={t("PACRA number")} name="companyNumber" maxLength={30} hint={t("Only for a registered school.")} />
      <Input label={t("Street or plot")} name="line" required maxLength={160} defaultValue={school.address ?? ""} /><Input label={t("Town")} name="town" required maxLength={60} defaultValue={school.city ?? ""} />
      <Select label={t("Province")} name="province" required blank={t("Choose")} options={Object.fromEntries(PROVINCES.map((p) => [p, p]))} /></div>
    <div><Submit>{t("Save and continue on Bila's page")}</Submit></div></ActionForm>;
  const needs = merchant.needs.filter((n) => NEEDS[n]);
  return <div className="stack" id="bila-stage" data-stage={merchant.status}><div className="row"><Badge value={merchant.status === "ready" ? "active" : ["rejected", "paused"].includes(merchant.status) ? "cancelled" : "pending"}>{t(STAGES[merchant.status] ?? "Not finished yet")}</Badge></div>
    {unfinished(merchant) && <><p>{t(merchant.status === "needs_something" ? "Bila needs something more before parents can pay:" : "Almost done. The owner of the school finishes on Bila's page:")}</p>{needs.length > 0 && <ul className="bullets">{needs.map((n) => <li key={n}>{t(NEEDS[n])}</li>)}</ul>}<p className="muted small">{t("Use a phone with a camera, and have the NRC or passport and the papers ready. You can stop and carry on later.")}</p>{go("visit", t("Continue on Bila's page"))}</>}
    {merchant.status === "pending" && <p>{t("Everything was sent. Bila is checking the school's papers. We tell you here as soon as parents can pay.")}</p>}
    {["rejected", "paused"].includes(merchant.status) && <p className="note bad">{t("Bila has stopped payments for this school, so parents can't pay by phone now. Write to us and we will ask Bila why.")}</p>}
    {merchant.status === "ready" && <><p>{t("Parents can pay. Bila pays the school every day, every week or when you ask: you choose on Bila's page. You also see your balance there, change the account you are paid into, and refund a parent.")} {share(merchant.percent)}</p>
      {needs.includes("fix_payout_account") && <p className="note bad">{t(NEEDS.fix_payout_account)}</p>}{fresh && <p className="hint">{t("Bila lets a new school receive K50,000 in all until 30 days after its first payment. Write to us before a busy time, such as the first week of term, so we can ask Bila for more.")}</p>}
      <p className="hint">{t("If you refund a parent on Bila's page, record it on the invoice here too, so the invoice stays right.")}</p>{go("money", t("See the school's money at Bila"), false)}</>}</div>;
}

/** How a school stands with Bila, for the owner. */
function Stage({ m, want }: { m: Merchant | null; want: number }) {
  if (!m) return <span className="muted">Not set up</span>;
  return <span><Badge value={m.status === "ready" ? "active" : "pending"}>{STAGES[m.status] ?? m.status}</Badge>{!m.live && <span className="muted small"> test</span>}{m.percent !== want && <><br /><span className="small">Bila keeps {m.percent}%, the agreement says {want}%. Change it in your Bila dashboard, under Merchants.</span></>}</span>;
}
type FeeSchool = { id: string; name: string; shown: string | null; merchant: Merchant | null; want: number; got: number; held: number; taken: number };
/** The platform owner's Bila account: a number schools send money to by hand, the keys for automatic requests, and schools' fees. */
export function OwnerMomo({ accounts, currency, action, practice, site, schools }: { accounts: Account[]; currency: string; action: Action; practice: Action; site?: string; schools: FeeSchool[] }) {
  const a = accounts.find((x) => x.provider === "bila") ?? null; const set = PROVIDERS.bila; const auto = hasKeys(a); const takes = auto ? accountCurrency(a) : null; const fees = a?.settings.platforms === "on"; const held = schools.filter((x) => x.held > 0);
  const state = auto && a.live ? "Automatic payments on" : a?.numbers ? "Number shown to schools" : auto ? "Keys saved, not in use" : "Not set up";
  return <div className="stack"><section className="stack pay-service" id="pay-bila"><div className="row between"><h3>{set.label}</h3><Badge value={(auto && a.live) || a?.numbers ? "active" : "draft"}>{state}</Badge></div>
    {takes && takes !== currency && <p className="note warn">This account takes {takes}, but you charge schools in {currency}. Automatic payments stay off until both are the same.</p>}
    <ActionForm action={action}>
      <div className="fields"><Input label="Number schools send money to" name="number" type="tel" defaultValue={a?.numbers ?? ""} autoComplete="off" hint="Your phone, till or merchant number" /><Input label="Name on the account" name="receiveName" defaultValue={a?.settings.receiveName ?? ""} autoComplete="off" hint="So schools can check they are paying the right person" /></div>
      <details open={auto || undefined}><summary>Automatic payments (needs a merchant account)</summary><div className="stack" style={{ marginTop: ".9rem" }}><p className="muted small">{set.note} A request then comes to the school's phone, they enter their PIN, and what they paid for opens by itself: their time, a certificate design, the date stamp or SMS.</p>
        <div className="fields">{set.settings.map((x) => { const kept = !!x.secret && !!a?.settings[x.key]; return <Input key={x.key} label={x.label} name={`set_${x.key}`} type={x.secret ? "password" : "text"} autoComplete="off" defaultValue={x.secret ? "" : a?.settings[x.key] ?? ""} placeholder={kept ? "Saved. Leave empty to keep it." : undefined} hint={x.hint} />; })}</div>
        {site && <p className="hint">Webhook address to add in your Bila dashboard: <code>{`${site}/momo/bila`}</code>, for the events payment.completed and payment.failed, and merchant.ready, merchant.needs_something, merchant.rejected and merchant.paused for schools. Then paste its signing secret above. The calls to Bila go through the payment relay when BILA_RELAY_URL is set on Vercel.</p>}
        <label className="check"><input type="checkbox" name="live" defaultChecked={!!a?.live} /> Real payments <span className="muted small">Leave unticked while you test. Schools see automatic payments only when this is ticked.</span></label>
        <label className="check"><input type="checkbox" name="platforms" defaultChecked={fees} /> Let schools take fees by phone <span className="muted small">Each school gets its own balance at Bila: parents' money goes there, Bila pays the school, and your commission comes to your wallet. Tick this once Bila has switched Bila Platforms on for this account.</span></label>
        {auto && <label className="check"><input type="checkbox" name="clear" /> Remove the saved keys</label>}</div></details>
      <div><Submit>Save mobile money</Submit></div></ActionForm></section>
    <section className="stack-s" id="school-names"><h3>School fees</h3><p className="muted small">{fees ? "Open: each school sets up its own balance at Bila, and its parents can pay once Bila says it is ready." : "Off: schools can give their name now, and set up their balance once you open it above."} Received is everything parents paid through Bila so far, before refunds. Your commission is the part Bila already put in your wallet. Bila starts with at most 20 schools, and K50,000 for each new school until 30 days after its first payment: ask Bila for more before the term begins.</p>
      {held.length > 0 && <p className="note warn" id="held">Money parents paid that is in your own wallet and belongs to the school: {held.map((x) => `${x.name} ${fmtMoney(x.held, "ZMW")}`).join(", ")}. Pay it on to the school if you haven't yet.</p>}
      <Table head={["School", "Name parents see", "At Bila", { num: "Received" }, { num: "Your commission" }]} empty="No school has given its business name yet." rows={schools.map((x) => [<Link key="s" href={`/platform/schools/${x.id}`}>{x.name}</Link>, x.shown ?? "Not given", <Stage key="b" m={x.merchant} want={x.want} />, fmtMoney(x.got, "ZMW"), fmtMoney(x.taken, "ZMW")])} /></section>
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
