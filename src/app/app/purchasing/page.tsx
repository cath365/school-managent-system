import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { savePurchaseAction } from "@/app/actions/oversight";
import { ActionForm, Submit } from "@/components/client";
import { Area, Head, Input, Select, Table } from "@/components/ui";
import { Status } from "@/components/oversight";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { refOptions } from "@/lib/engine";
import { fmtDay, fmtMoney } from "@/lib/format";
import { budgetUse } from "@/lib/approvals";
export const metadata = { title: "Purchasing" };

/** Purchase requests with their quotations, and budgets against what was really spent. */
export default async function Purchasing() {
  const ctx = await requireSchool(guard("purchasing")); const { t, db, sid } = ctx; const money = (n: number) => fmtMoney(n, ctx.school.currency); const R = s.purchaseRequests;
  const writes = ["admin", "accountant"].includes(ctx.role);
  const [list, budgets, deps, cats] = await Promise.all([
    db.select({ r: R, q: s.quotations.amount, dep: s.departments.name }).from(R).leftJoin(s.quotations, eq(s.quotations.id, R.chosenQuoteId)).leftJoin(s.departments, eq(s.departments.id, R.departmentId)).where(eq(R.schoolId, sid)).orderBy(desc(R.createdAt)).limit(200),
    db.select().from(s.budgets).where(eq(s.budgets.schoolId, sid)).orderBy(desc(s.budgets.startsOn)),
    writes ? refOptions(ctx, "departments") : [], writes ? refOptions(ctx, "expenseCategories") : [],
  ]);
  const used = await Promise.all(budgets.map(async (b) => ({ b, u: await budgetUse(db, sid, b) })));
  const names = Object.fromEntries((await Promise.all([refOptions(ctx, "departments"), refOptions(ctx, "expenseCategories")])).flat().map((o) => [o.id, o.label]));
  return <><Head title={t("Purchasing")}><Link className="btn" href="/app/suppliers">{t("Suppliers")}</Link><Link className="btn" href="/app/budgets">{t("Budgets")}</Link></Head>
    <p className="muted">{t("Record what the school needs to buy, add the quotations you get, compare them and send the chosen one for approval. An approved purchase becomes an approved expense, which is paid the usual way.")}</p>
    <section className="card flush"><h2>{t("Purchase requests")}</h2><Table head={[t("Number"), t("Title"), t("Department"), t("Needed by"), { num: t("Estimate") }, { num: t("Chosen price") }, t("Status")]} empty={t("No purchase requests yet.")} rows={list.map(({ r, q, dep }) => [
      <Link key="n" href={`/app/purchasing/${r.id}`}><b>{r.number}</b></Link>, <Link key="t" href={`/app/purchasing/${r.id}`}>{r.title}</Link>, dep ?? "", r.neededBy ? fmtDay(r.neededBy, ctx.lang) : "", money(r.estimate), q === null ? "—" : money(q), <Status key="s" value={r.status} t={t} />])} /></section>
    <section className="card flush" id="budgets"><div className="card-head row between"><h2>{t("Budgets")}</h2>{writes && <Link className="btn slim" href="/app/budgets/new">{t("Add budget")}</Link>}</div>
      <Table head={[t("Budget"), t("For"), t("Dates"), { num: t("Budget") }, { num: t("Spent") }, { num: t("Approved, not paid") }, { num: t("Left") }]} empty={t("No budgets yet.")} rows={used.map(({ b, u }) => [
        <Link key="b" href={`/app/budgets/${b.id}`}>{b.name}</Link>, [b.categoryId ? names[b.categoryId] : t("Every category"), b.departmentId ? names[b.departmentId] : t("every department")].join(", "), `${fmtDay(b.startsOn, ctx.lang)} – ${fmtDay(b.endsOn, ctx.lang)}`,
        money(b.amount), money(u.spent), money(u.held), <b key="l" className={u.left < 0 ? "bad" : undefined}>{money(u.left)}{u.left < 0 ? ` (${t("over")})` : ""}</b>])} /></section>
    {writes && <section className="card"><h2>{t("New purchase request")}</h2><ActionForm action={savePurchaseAction}><div className="fields">
      <Input label={t("Title")} name="title" required maxLength={200} /><Input label={t("Estimate")} name="estimate" inputMode="decimal" placeholder="0.00" />
      <Select label={t("Department")} name="departmentId" blank={t("None")} options={deps} /><Select label={t("Category")} name="categoryId" blank={t("None")} options={cats} />
      <Select label={t("Budget")} name="budgetId" blank={t("None")} options={budgets.map((b) => ({ id: b.id, label: b.name }))} /><Input label={t("Needed by")} name="neededBy" type="date" />
      <Area label={t("What is needed, and why")} name="description" maxLength={2000} /></div><div><Submit>{t("Save request")}</Submit></div></ActionForm></section>}
  </>;
}
