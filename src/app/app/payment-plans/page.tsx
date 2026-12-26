import Link from "next/link";
import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { remindNow } from "@/app/actions/plans";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { addDays, fmtDay, fmtMoney } from "@/lib/format";
import { PAGES, guard } from "@/lib/nav";
import { behind, planState } from "@/lib/discounts";
import { partsOf } from "@/lib/plans";
export const metadata = { title: "Payment plans" };

export default async function PaymentPlans({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await requireSchool(guard("payment-plans")); const { t, db, sid } = ctx; const show = (await searchParams).show === "missed" ? "missed" : (await searchParams).show === "done" ? "done" : "open";
  const money = (n: number) => fmtMoney(n, ctx.school.currency); const week = addDays(ctx.today, 7); const edit = ["admin", "accountant"].includes(ctx.role); const opens = PAGES.invoices.roles.includes(ctx.role); // the proprietor follows plans here, without opening invoices
  const rows = await db.select({ plan: s.paymentPlans, inv: s.invoices, first: s.students.firstName, last: s.students.lastName, no: s.students.admissionNo, cls: s.classes.name, parent: s.parents.name, phone: s.parents.phone })
    .from(s.paymentPlans).innerJoin(s.invoices, eq(s.invoices.id, s.paymentPlans.invoiceId)).innerJoin(s.students, eq(s.students.id, s.invoices.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
    .where(and(eq(s.paymentPlans.schoolId, sid), eq(s.invoices.cancelled, false))).orderBy(asc(s.students.firstName), asc(s.students.lastName));
  const parts = rows.length ? await db.select().from(s.planParts).where(inArray(s.planParts.planId, rows.map((r) => r.plan.id))).orderBy(asc(s.planParts.n)) : [];
  const all = rows.map((r) => {
    const st = planState(partsOf(parts.filter((p) => p.planId === r.plan.id)), r.inv.paid - r.plan.paidBefore, ctx.today); const next = st.find((p) => p.state !== "paid");
    const late = behind(st, ctx.today); const done = r.inv.paid >= r.inv.total;
    return { ...r, st, next, late, done, soon: !!next && next.dueOn <= week && next.dueOn >= ctx.today };
  });
  const open = all.filter((r) => !r.done); const missed = open.filter((r) => r.late > 0); const soon = open.filter((r) => r.soon);
  const list = show === "missed" ? missed : show === "done" ? all.filter((r) => r.done) : open;
  const tab = (k: string, label: string, n: number) => <Link key={k} href={k === "open" ? "/app/payment-plans" : `/app/payment-plans?show=${k}`} className={`btn slim${show === k ? " primary" : ""}`}>{t(label)} ({n})</Link>;
  return <><Head title={t("Payment plans")}>{edit && <ActionForm action={remindNow} className="row"><Submit className="btn">{t("Send reminders now")}</Submit></ActionForm>}</Head>
    <div className="tiles">
      <div className="tile blue"><b>{open.length}</b><span>{t("Plans being paid")}</span><small>{money(open.reduce((n, r) => n + r.inv.total - r.inv.paid, 0))} {t("still to pay")}</small></div>
      <div className="tile sky"><b>{soon.length}</b><span>{t("Parts due this week")}</span><small>{money(soon.reduce((n, r) => n + (r.next ? r.next.amount - r.next.paid : 0), 0))}</small></div>
      <div className={`tile ${missed.length ? "coral" : "neutral"}`}><b>{missed.length}</b><span>{t("Behind on their plan")}</span><small>{money(missed.reduce((n, r) => n + r.late, 0))} {t("missed")}</small></div>
    </div>
    <p className="muted">{t("A payment plan is agreed on an invoice: open the invoice and choose Pay in parts. Payments on the invoice pay the parts in order. Families are reminded in the app 3 days before each part, and once if one is missed; by SMS too if it is ticked on the SMS page.")}</p>
    <div className="row" style={{ margin: "1rem 0" }}>{[tab("open", "Being paid", open.length), tab("missed", "Behind", missed.length), tab("done", "Paid in full", all.length - open.length)]}</div>
    <section className="card flush"><Table head={[t("Student"), t("Class"), t("Parent"), t("Invoice"), t("Parts paid"), t("Next part"), { num: t("Missed") }, { num: t("Balance") }]}
      empty={t(show === "missed" ? "Nobody is behind on a payment plan." : show === "done" ? "No payment plan has been paid in full yet." : "No payment plans yet. Open an invoice and choose Pay in parts.")}
      rows={list.map((r) => [<span key="s"><b>{r.first} {r.last}</b> <span className="muted small">{r.no}</span></span>, r.cls, <span key="p">{r.parent}{r.phone && <><br /><a className="small" href={`tel:${r.phone}`}>{r.phone}</a></>}</span>,
        opens ? <Link key="i" href={`/app/invoices/${r.inv.id}`}>{r.inv.number}</Link> : r.inv.number, `${r.st.filter((p) => p.state === "paid").length} / ${r.st.length}`,
        r.next ? <span key="n">{money(r.next.amount - r.next.paid)}, {fmtDay(r.next.dueOn, ctx.lang)}</span> : <Badge key="d" value="paid">{t("Paid")}</Badge>,
        r.late > 0 ? <Badge key="l" value="overdue">{money(r.late)}</Badge> : "", money(Math.max(0, r.inv.total - r.inv.paid))])} /></section></>;
}
