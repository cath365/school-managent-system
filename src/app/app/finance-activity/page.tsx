import Link from "next/link";
import { AutoForm } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { Diff, Status } from "@/components/oversight";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { fmtMoment, fmtMoney, isDay } from "@/lib/format";
import { METHODS } from "@/lib/resources";
import { LEVEL_LABEL } from "@/lib/approvals";
import { ACTION_LABEL, ENTITY_LABEL } from "@/lib/finance-audit";
import { ACTIVITY_KINDS, activity, history } from "@/lib/proprietor";
export const metadata = { title: "Financial activity" };

const CHECK: Record<string, string> = { hand: "Recorded by hand, not matched", reported: "Reported by a parent, confirmed by the school", "": "—" };
const ROLE: Record<string, string> = { admin: "Administrator", accountant: "Accountant", proprietor: "Proprietor", support: "Platform support" };

/** Every money record as it is made, with who made it, and the full history of changes. Accountants don't have to send anything: it is all here. */
export default async function FinanceActivity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("finance-activity")); const { t } = ctx; const q = await searchParams; const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const view = q.view === "history" ? "history" : "records"; const kind = q.kind && q.kind in ACTIVITY_KINDS ? q.kind : undefined;
  const from = isDay(q.from ?? "") ? q.from : undefined, to = isDay(q.to ?? "") ? q.to : undefined;
  const url = (o: Record<string, string | number | undefined>) => `?${new URLSearchParams(Object.entries({ view, kind, from, to, page, ...o }).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`;
  const pager = (total: number, per: number) => total > per && <div className="row">{page > 1 && <Link className="btn slim" href={url({ page: page - 1 })}>{t("Previous")}</Link>}{t("Page")} {page} / {Math.ceil(total / per)}{page * per < total && <Link className="btn slim" href={url({ page: page + 1 })}>{t("Next")}</Link>}</div>;
  const check = (c: string) => c.startsWith("matched:") ? <Badge value="good">{t("Matched to")} {c.slice(8)}</Badge> : c.startsWith("paid:") ? `${t("Paid")}${c.slice(5) ? `, ${t(METHODS[c.slice(5)] ?? c.slice(5))}` : ""}` : t(CHECK[c] ?? c);
  const tabs = <nav className="row no-print" aria-label={t("View")}>{([["records", "Money records"], ["history", "Change history"]] as const).map(([k, l]) => <Link key={k} className={`btn slim ${view === k ? "primary" : ""}`} href={`?view=${k}`} aria-current={view === k ? "page" : undefined}>{t(l)}</Link>)}</nav>;
  if (view === "history") {
    const h = await history(ctx, { page });
    return <><Head title={t("Financial activity")} />{tabs}<p className="muted">{t("Every addition, change, removal, approval and payment of a money record, with what it was before and after. Nothing here can be changed or removed.")}</p>
      <section className="card flush"><Table head={[t("When"), t("Who"), t("Record"), t("What"), { num: t("Amount") }, t("Before"), t("After")]} empty={t("No changes recorded.")} rows={h.rows.map((c) => [
        fmtMoment(c.createdAt, ctx.tz, ctx.lang), <span key="w">{c.userName}<br /><span className="small muted">{t(ROLE[c.role] ?? c.role)}</span></span>, <span key="r">{t(ENTITY_LABEL[c.entity] ?? c.entity)}<br /><span className="small">{c.entityId && c.entity === "expense" ? <Link href={`/app/expenses/${c.entityId}`}>{c.reference}</Link> : c.entityId && c.entity === "purchase" ? <Link href={`/app/purchasing/${c.entityId}`}>{c.reference}</Link> : c.reference}</span></span>,
        <Badge key="a" value={["removed", "reversed", "rejected", "cancelled"].includes(c.action) ? "rejected" : c.action === "changed" ? "pending" : "good"}>{t(ACTION_LABEL[c.action] ?? c.action)}</Badge>, c.amount === null ? "" : fmtMoney(c.amount, ctx.school.currency), <Diff key="b" ctx={ctx} v={c.before} />, <Diff key="f" ctx={ctx} v={c.after} note={c.note} />])} /></section>{pager(h.total, h.per)}</>;
  }
  const a = await activity(ctx, { kind, from: from && to ? from : undefined, to: from && to ? to : undefined, page });
  return <><Head title={t("Financial activity")}><a className="btn" href={`/app/finance-reports/export?what=activity${kind ? `&kind=${kind}` : ""}${from && to ? `&from=${from}&to=${to}` : ""}`} download>{t("Export")} (CSV)</a></Head>{tabs}
    <p className="muted">{t("Every receipt, expense and other income, newest first, as soon as it is recorded. Receipts made by an online payment service are matched to it; the others were recorded by hand.")}</p>
    <AutoForm><input type="hidden" name="view" value="records" /><div><label htmlFor="kind">{t("Show")}</label><select id="kind" name="kind" defaultValue={kind ?? ""}><option value="">{t("All")}</option>{Object.entries(ACTIVITY_KINDS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
      <div><label htmlFor="from">{t("From")}</label><input id="from" type="date" name="from" defaultValue={from} /></div><div><label htmlFor="to">{t("To")}</label><input id="to" type="date" name="to" defaultValue={to} /></div><button className="btn">{t("Search")}</button></AutoForm>
    <section className="card flush"><Table head={[t("Made"), t("Last changed"), t("By"), t("Record"), t("Reference"), t("Category"), { num: t("Amount") }, t("Approval"), t("Reconciliation")]} empty={t("No money recorded yet.")} rows={a.rows.map((r) => [
      fmtMoment(r.createdAt, ctx.tz, ctx.lang), r.changedAt.getTime() - r.createdAt.getTime() > 1000 ? fmtMoment(r.changedAt, ctx.tz, ctx.lang) : "—", r.by ?? "—", r.href ? <Link key="l" href={r.href}>{t(ACTIVITY_KINDS[r.kind])}: {r.title}</Link> : `${t(ACTIVITY_KINDS[r.kind])}: ${r.title}`, r.reference ?? "",
      r.kind === "receipt" ? t(METHODS[r.category ?? ""] ?? r.category ?? "") : r.category ?? "", fmtMoney(r.amount, ctx.school.currency),
      r.kind === "expense" ? <span key="s"><Status value={r.status} t={t} />{r.level ? <span className="small muted"> {t(LEVEL_LABEL[r.level])}</span> : null}</span> : r.status === "cancelled" ? <Badge key="s" value="cancelled">{t("Cancelled")}</Badge> : <span key="s" className="muted small">{t("No approval needed")}</span>,
      r.kind === "receipt" && r.status === "cancelled" ? t("Cancelled") : check(r.check)])} /></section>{pager(a.total, a.per)}</>;
}
