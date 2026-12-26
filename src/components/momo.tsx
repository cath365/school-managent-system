import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Submit } from "@/components/client";
import { MomoFields, MomoWatch } from "@/components/momo-client";
import { Area, Badge, Input, Table } from "@/components/ui";
import { OWNER_SERVICES, PROVIDERS, STARTING, accountCurrency, hasKeys, pretendAllowed, type Account, type MomoRow, type OwnerService } from "@/lib/momo";
import { fmtMoment, fmtMoney } from "@/lib/format";
import type { FormState } from "@/lib/core";

type T = (x: string) => string;
type Action = (prev: FormState, form: FormData) => Promise<FormState>;
export const momoWords = (t: T) => ({ waiting: t("Waiting for the payer to enter their PIN on the phone."), practice: t("Practice mode: answer here as if you were the phone."), pay: t("Pay"), decline: t("Turn down") });
const STATUS: Record<string, string> = { waiting: "Waiting", paid: "Paid", failed: "Did not go through" };

/** The settings form: which service, its keys, and the numbers payers can send money to by themselves. */
export function MomoSetup({ account, action, t }: { account: Account | null; action: Action; t: T }) {
  const a = account; const providers = Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: t(p.label), note: t(p.note), settings: p.settings.map((x) => ({ ...x, label: t(x.label), hint: x.hint && t(x.hint) })) }));
  const values: Record<string, string> = { __live: a?.live ? "1" : "" }; const saved: string[] = [];
  if (a && a.provider in PROVIDERS) for (const x of PROVIDERS[a.provider as keyof typeof PROVIDERS].settings) { if (x.secret) { if (a.settings[x.key]) saved.push(x.key); } else values[x.key] = a.settings[x.key] ?? ""; }
  return <ActionForm action={action}>
    <MomoFields providers={providers} current={a?.provider ?? "off"} values={values} saved={saved} words={{ service: t("Mobile money service"), off: t("Off"), live: t("Real payments"), liveHint: t("Leave unticked while you test with the service's test keys."), keep: t("Saved. Leave empty to keep it.") }}>
      <div className="fields"><Area label={t("Numbers parents can send money to")} name="numbers" defaultValue={a?.numbers ?? ""} hint={t("Optional. For example: M-Pesa paybill 123456, account number: the invoice number. Parents see this on their invoices and can then send you the transaction code.")} /></div>
    </MomoFields>
    <div><Submit>{t("Save mobile money settings")}</Submit></div>
  </ActionForm>;
}

/** The platform owner's services, side by side: a number schools send money to, and keys for automatic requests. */
export function OwnerMomo({ accounts, currency, action, practice, site }: { accounts: Account[]; currency: string; action: Action; practice: Action; site?: string }) {
  const one = (p: OwnerService) => {
    const a = accounts.find((x) => x.provider === p) ?? null; const set = PROVIDERS[p]; const auto = hasKeys(a); const takes = auto ? accountCurrency(a) : null;
    const state = auto && a.live ? "Automatic payments on" : a?.numbers ? "Number shown to schools" : auto ? "Keys saved, not in use" : "Not set up";
    return <section key={p} className="stack pay-service" id={`pay-${p}`}><div className="row between"><h3>{set.label}</h3><Badge value={(auto && a.live) || a?.numbers ? "active" : "draft"}>{state}</Badge></div>
      {takes && takes !== currency && <p className="note warn">This account takes {takes}, but you charge schools in {currency}. Automatic payments stay off until both are the same.</p>}
      <ActionForm action={action}><input type="hidden" name="provider" value={p} />
        <div className="fields"><Input label="Number schools send money to" name="number" id={`${p}-number`} type="tel" defaultValue={a?.numbers ?? ""} autoComplete="off" hint="Your phone, till or merchant number" /><Input label="Name on the account" name="receiveName" id={`${p}-name`} defaultValue={a?.settings.receiveName ?? ""} autoComplete="off" hint="So schools can check they are paying the right person" /></div>
        <details open={auto || undefined}><summary>Automatic payments (needs a merchant account)</summary><div className="stack" style={{ marginTop: ".9rem" }}><p className="muted small">{p === "lenco" ? "The easiest way in Zambia. Open a Lenco business account, then create an API token in the Lenco Pay part of your Lenco dashboard. Lenco's fee is added on top for the school, so you receive the whole amount. Kwacha only." : set.note} A request then comes to the school's phone, they enter their PIN, and what they paid for opens by itself: their time, a certificate design, the date stamp or SMS.</p>
          <div className="fields">{set.settings.map((x) => { const kept = !!x.secret && !!a?.settings[x.key]; return <Input key={x.key} label={x.label} name={`set_${x.key}`} id={`${p}-${x.key}`} type={x.secret ? "password" : "text"} autoComplete="off" defaultValue={x.secret ? "" : a?.settings[x.key] ?? STARTING[p][x.key] ?? ""} placeholder={kept ? "Saved. Leave empty to keep it." : undefined} hint={x.hint} />; })}</div>
          {p === "bila" && site && <p className="hint">Webhook address to add in your Bila dashboard: <code>{`${site}/momo/bila`}</code>. Then paste its signing secret above. The calls to Bila go through the payment relay when BILA_RELAY_URL is set on Vercel.</p>}
          <label className="check"><input type="checkbox" name="live" defaultChecked={!!a?.live} /> Real payments <span className="muted small">Leave unticked while you test. Schools see automatic payments only when this is ticked.</span></label>
          {auto && <label className="check"><input type="checkbox" name="clear" /> Remove the saved keys</label>}</div></details>
        <div><Submit>{`Save ${set.label}`}</Submit></div></ActionForm></section>;
  };
  return <div className="stack">{OWNER_SERVICES.map(one)}
    {pretendAllowed() && <ActionForm action={practice}><label className="check"><input type="checkbox" name="practice" id="practice" defaultChecked={accounts.some((a) => a.provider === "practice")} /> Practice mode <span className="muted small">Only on your own computer: schools can try paying, and no real money moves.</span></label><div><Submit className="btn">Save practice mode</Submit></div></ActionForm>}</div>;
}

/** A list of requests and reported payments. Waiting requests keep checking themselves. */
export function MomoTable({ rows, t, tz, lang, follow, invoices, empty, extra }: { rows: MomoRow[]; t: T; tz: string; lang: string; follow: (m: MomoRow) => boolean; invoices?: Record<string, string>; empty: string; extra?: (m: MomoRow) => ReactNode }) {
  const words = momoWords(t);
  return <Table head={[t("Date"), t("Paid from"), ...(invoices ? [t("Invoice")] : []), { num: t("Amount") }, t("Status"), t("Details")]} empty={empty} rows={rows.map((m) => [
    fmtMoment(m.createdAt, tz, lang), <span key="p">{m.provider === "stripe" ? t("Card") : m.provider === "flutterwave" ? "Flutterwave" : m.phone}<br /><span className="muted small">{m.userName}</span></span>,
    ...(invoices ? [m.invoiceId ? <Link key="i" href={`/app/invoices/${m.invoiceId}`}>{invoices[m.invoiceId] ?? t("Open")}</Link> : ""] : []),
    m.fee > 0 ? <span key="a">{fmtMoney(m.amount, m.currency)}<br /><span className="muted small">+ {fmtMoney(m.fee, m.currency)} {t("fee")}</span></span> : fmtMoney(m.amount, m.currency),
    <Badge key="s" value={m.status}>{m.provider === "manual" && m.status === "waiting" ? t("To be checked") : t(STATUS[m.status])}</Badge>,
    <div key="d" className="stack-s">{m.receipt && <span className="small">{t("Transaction")}: <b>{m.receipt}</b></span>}{m.message && <span className="small">{t(m.message)}</span>}
      {m.status === "waiting" && m.provider !== "manual" && follow(m) && <MomoWatch id={m.id} practice={m.provider === "practice"} card={m.provider === "stripe" || m.provider === "flutterwave"} words={m.provider === "stripe" ? { ...words, waiting: t("Waiting for the card payment to finish.") } : m.provider === "flutterwave" ? { ...words, waiting: t("Waiting for the payment on Flutterwave to finish.") } : words} />}{extra?.(m)}</div>,
  ])} />;
}
