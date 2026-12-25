import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { Badge, Head, Table } from "@/components/ui";
import { Status } from "@/components/oversight";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { fmtDay, fmtMoment, fmtMoney } from "@/lib/format";
import { LEVEL_LABEL, decisionFor, getSettings } from "@/lib/approvals";
export const metadata = { title: "Expense approvals" };

/** Expenses and purchase requests waiting for a decision, the ones approved and not yet paid, and the latest decisions. */
export default async function Approvals() {
  const ctx = await requireSchool(guard("approvals")); const { t, db, sid } = ctx; const x = await getSettings(db, sid); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const E = s.expenses, R = s.purchaseRequests, A = s.expenseApprovals;
  const [waiting, buys, unpaid, recent] = await Promise.all([
    db.select({ e: E, cat: s.expenseCategories.name }).from(E).leftJoin(s.expenseCategories, eq(s.expenseCategories.id, E.categoryId)).where(and(eq(E.schoolId, sid), inArray(E.status, ["submitted", "pending"]))).orderBy(desc(E.level), E.submittedAt),
    db.select().from(R).where(and(eq(R.schoolId, sid), inArray(R.status, ["submitted", "pending"]))).orderBy(desc(R.level), R.submittedAt),
    db.select().from(E).where(and(eq(E.schoolId, sid), inArray(E.status, ["approved", "payment_pending"]))).orderBy(E.decidedAt),
    db.select().from(A).where(eq(A.schoolId, sid)).orderBy(desc(A.createdAt)).limit(15),
  ]);
  const me = { role: ctx.role, userId: ctx.user.id, support: !!ctx.supportBy };
  const can = (i: { level: number | null; requestedBy: string | null; status: string }) => { const d = decisionFor(me, { level: i.level ?? 2, requestedBy: i.requestedBy, status: i.status }, x); return d.approve ? <Badge value="pending">{t("You can decide")}</Badge> : d.recommend ? <Badge value="info">{t("You can recommend")}</Badge> : <span className="muted small">{t(d.why ?? "")}</span>; };
  return <><Head title={t("Expense approvals")}>{["admin", "accountant"].includes(ctx.role) && <Link className="btn" href="/app/expenses/new">{t("New expense")}</Link>}<Link className="btn" href="/app/purchasing">{t("Purchasing")}</Link></Head>
    {!x.approvalsOn && <p className="note">{t("Expense approvals are off, so new expenses are recorded as paid straight away. Purchase requests are still approved here.")} {["admin", "proprietor"].includes(ctx.role) && <Link href="/app/finance-settings">{t("Approval limits and alerts")}</Link>}</p>}
    <p className="muted small">{t("Limits")}: {t("Accountant")} {x.accountantLimit > 0 ? `${t("up to")} ${money(x.accountantLimit)}` : t("none")} · {t("Administrator")} {x.adminLimit === null ? t("any amount above that") : `${t("up to")} ${money(x.adminLimit)}`}{x.adminLimit !== null && <> · {t("Proprietor")} {t("above")} {money(x.adminLimit)}</>}{x.selfApproval ? ` · ${t("People may approve what they asked for themselves.")}` : ""}</p>
    <section className="card flush"><h2>{t("Expenses waiting for approval")}</h2><Table head={[t("Expense"), t("Category"), t("Asked for by"), t("Sent"), t("Needs"), { num: t("Amount") }, t("Status"), ""]} empty={t("Nothing is waiting.")} rows={waiting.map(({ e, cat }) => [
      <Link key="l" href={`/app/expenses/${e.id}`}><b>{e.title}</b></Link>, cat ?? "", e.requestedName ?? "", e.submittedAt ? fmtMoment(e.submittedAt, ctx.tz, ctx.lang) : "", e.level ? t(LEVEL_LABEL[e.level]) : "", money(e.amount), <Status key="s" value={e.status} t={t} />, can(e)])} /></section>
    <section className="card flush"><h2>{t("Purchase requests waiting for approval")}</h2><Table head={[t("Request"), t("Asked for by"), t("Sent"), t("Needs"), t("Status"), ""]} empty={t("Nothing is waiting.")} rows={buys.map((p) => [
      <Link key="l" href={`/app/purchasing/${p.id}`}><b>{p.number}</b> {p.title}</Link>, p.requestedName ?? "", p.submittedAt ? fmtMoment(p.submittedAt, ctx.tz, ctx.lang) : "", p.level ? t(LEVEL_LABEL[p.level]) : "", <Status key="s" value={p.status} t={t} />, can(p)])} /></section>
    <section className="card flush"><h2>{t("Approved, not yet paid")}</h2><Table head={[t("Expense"), t("Approved on"), { num: t("Amount") }, t("Status")]} empty={t("Nothing is waiting to be paid.")} rows={unpaid.map((e) => [<Link key="l" href={`/app/expenses/${e.id}`}>{e.title}</Link>, e.decidedAt ? fmtDay(e.decidedAt.toISOString().slice(0, 10), ctx.lang) : "", money(e.amount), <Status key="s" value={e.status} t={t} />])} /></section>
    <section className="card flush"><h2>{t("Latest decisions")}</h2><Table head={[t("When"), t("Who"), t("Decision"), t("On"), { num: t("Amount") }, t("Reason")]} empty={t("Nothing decided yet.")} rows={recent.map((d) => [
      fmtMoment(d.createdAt, ctx.tz, ctx.lang), d.userName, t(({ submitted: "Sent for approval", recommended: "Recommended", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" } as Record<string, string>)[d.decision] ?? d.decision),
      d.expenseId ? <Link key="o" href={`/app/expenses/${d.expenseId}`}>{d.reference}</Link> : <Link key="o" href={`/app/purchasing/${d.purchaseId}`}>{d.reference}</Link>, fmtMoney(d.amount, d.currency), d.reason ?? ""])} /></section>
  </>;
}
