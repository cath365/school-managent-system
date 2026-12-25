import Link from "next/link";
import { StateBadge } from "@/components/statements";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney } from "@/lib/format";
import { fromCents } from "@/lib/cents";
import { leftCents, monthName, openBalances, statementList } from "@/lib/statements";
export const metadata = { title: "Platform statements" };
/* The platform's monthly statements of the commission this school owes on fees paid online. */
export default async function Statements() {
  const ctx = await requireSchool({ roles: ["admin", "accountant"], evenIfClosed: true }); const { t, db, sid } = ctx;
  const [rows, open] = await Promise.all([statementList(db, { schoolId: sid, limit: 120 }), openBalances(db, sid)]);
  return <><Head title={t("Platform statements")} />
    <p className="muted small">{t("Each month the platform sends a statement of its commission on the school fees your school received online. The fees themselves went straight to your school's own account.")}</p>
    {open.length > 0 && <div className="tiles">{open.map((o) => <div key={o.currency} className={`tile ${o.overdue ? "coral" : "blue"}`}><b>{fmtMoney(o.left, o.currency)}</b><span>{t("Left to pay")}</span><small>{o.n} {t(o.n === 1 ? "statement" : "statements")}{o.overdue ? `, ${o.overdue} ${t("overdue")}` : ""}</small></div>)}</div>}
    <section className="card flush"><Table head={[t("Statement"), t("Month"), t("Issued on"), t("Due on"), { num: t("Total") }, { num: t("Paid") }, { num: t("Left to pay") }, t("Status")]} empty={t("No statements yet.")}
      rows={rows.map(({ st }) => { const money = (n: number) => fmtMoney(n, st.currency); return [<Link key="n" href={`/app/statements/${st.id}`}><b>{st.number}</b></Link>, monthName(st.month, ctx.lang), fmtDay(st.issuedOn, ctx.lang), fmtDay(st.dueOn, ctx.lang), money(st.total), money(st.paid), st.status === "cancelled" ? "" : money(Math.max(0, fromCents(leftCents(st)))), <StateBadge key="s" st={st} t={t} />]; })} /></section></>;
}
