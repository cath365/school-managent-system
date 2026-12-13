import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Submit } from "@/components/client";
import { MomoFields, MomoWatch } from "@/components/momo-client";
import { Area, Badge, Table } from "@/components/ui";
import { PROVIDERS, type Account, type MomoRow } from "@/lib/momo";
import { fmtMoment, fmtMoney } from "@/lib/format";
import type { FormState } from "@/lib/core";

type T = (x: string) => string;
type Action = (prev: FormState, form: FormData) => Promise<FormState>;
export const momoWords = (t: T) => ({ waiting: t("Waiting for the payer to enter their PIN on the phone."), practice: t("Practice mode: answer here as if you were the phone."), pay: t("Pay"), decline: t("Turn down") });
const STATUS: Record<string, string> = { waiting: "Waiting", paid: "Paid", failed: "Did not go through" };

/** The settings form: which service, its keys, and the numbers payers can send money to by themselves. */
export function MomoSetup({ account, action, t, owner }: { account: Account | null; action: Action; t: T; owner?: boolean }) {
  const a = account; const providers = Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: t(p.label), note: t(p.note), settings: p.settings.map((x) => ({ ...x, label: t(x.label), hint: x.hint && t(x.hint) })) }));
  const values: Record<string, string> = { __live: a?.live ? "1" : "" }; const saved: string[] = [];
  if (a && a.provider in PROVIDERS) for (const x of PROVIDERS[a.provider as keyof typeof PROVIDERS].settings) { if (x.secret) { if (a.settings[x.key]) saved.push(x.key); } else values[x.key] = a.settings[x.key] ?? ""; }
  return <ActionForm action={action}>
    <MomoFields providers={providers} current={a?.provider ?? "off"} values={values} saved={saved} words={{ service: t("Mobile money service"), off: t("Off"), live: t("Real payments"), liveHint: t("Leave unticked while you test with the service's test keys."), keep: t("Saved. Leave empty to keep it."), practiceWarn: owner ? "While practice mode is on, schools can extend their time without paying. Use it only to try things out." : undefined }}>
      {!owner && <div className="fields"><Area label={t("Numbers parents can send money to")} name="numbers" defaultValue={a?.numbers ?? ""} hint={t("Optional. For example: M-Pesa paybill 123456, account number: the invoice number. Parents see this on their invoices and can then send you the transaction code.")} /></div>}
    </MomoFields>
    <div><Submit>{t("Save mobile money settings")}</Submit></div>
  </ActionForm>;
}

/** A list of requests and reported payments. Waiting requests keep checking themselves. */
export function MomoTable({ rows, t, tz, lang, follow, invoices, empty, extra }: { rows: MomoRow[]; t: T; tz: string; lang: string; follow: (m: MomoRow) => boolean; invoices?: Record<string, string>; empty: string; extra?: (m: MomoRow) => ReactNode }) {
  const words = momoWords(t);
  return <Table head={[t("Date"), t("Paid from"), ...(invoices ? [t("Invoice")] : []), { num: t("Amount") }, t("Status"), t("Details")]} empty={empty} rows={rows.map((m) => [
    fmtMoment(m.createdAt, tz, lang), <span key="p">{m.phone}<br /><span className="muted small">{m.userName}</span></span>,
    ...(invoices ? [m.invoiceId ? <Link key="i" href={`/app/invoices/${m.invoiceId}`}>{invoices[m.invoiceId] ?? t("Open")}</Link> : ""] : []),
    fmtMoney(m.amount, m.currency),
    <Badge key="s" value={m.status}>{m.provider === "manual" && m.status === "waiting" ? t("To be checked") : t(STATUS[m.status])}</Badge>,
    <div key="d" className="stack-s">{m.receipt && <span className="small">{t("Transaction")}: <b>{m.receipt}</b></span>}{m.message && <span className="small">{t(m.message)}</span>}
      {m.status === "waiting" && m.provider !== "manual" && follow(m) && <MomoWatch id={m.id} practice={m.provider === "practice"} words={words} />}{extra?.(m)}</div>,
  ])} />;
}
