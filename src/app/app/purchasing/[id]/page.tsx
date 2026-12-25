import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { addQuoteAction, chooseQuoteAction, purchaseStep, savePurchaseAction } from "@/app/actions/oversight";
import { ActionForm, Submit } from "@/components/client";
import { Area, Badge, Head, Input, Select, Table } from "@/components/ui";
import { ChangeList, DecisionList, Status } from "@/components/oversight";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { refOptions } from "@/lib/engine";
import { fmtDay, fmtMoney, isUuid } from "@/lib/format";
import { LEVEL_LABEL, approvalHistory, budgetUse, deciders, decisionFor, getSettings, levelFor } from "@/lib/approvals";
export const metadata = { title: "Purchase request" };

/** One purchase request: its quotations side by side, the one chosen, its approval and the expense it became. */
export default async function Purchase({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool(guard("purchasing")); const { t, db, sid } = ctx; const { id } = await params; if (!isUuid(id)) notFound();
  const [p] = await db.select().from(s.purchaseRequests).where(and(eq(s.purchaseRequests.id, id), eq(s.purchaseRequests.schoolId, sid))); if (!p) notFound();
  const money = (n: number) => fmtMoney(n, ctx.school.currency); const x = await getSettings(db, sid);
  const quotes = await db.select({ q: s.quotations, sup: s.suppliers.name }).from(s.quotations).innerJoin(s.suppliers, eq(s.suppliers.id, s.quotations.supplierId)).where(and(eq(s.quotations.purchaseId, id), eq(s.quotations.schoolId, sid))).orderBy(asc(s.quotations.amount));
  const chosen = quotes.find((q) => q.q.id === p.chosenQuoteId); const amount = chosen?.q.amount ?? p.estimate; const level = p.level ?? levelFor(amount, x);
  const draft = ["draft", "rejected"].includes(p.status); const writes = ["admin", "accountant"].includes(ctx.role) && !ctx.supportBy; const waiting = ["submitted", "pending"].includes(p.status);
  const [decisions, suppliers, deps, cats, budgets, who, [budget]] = await Promise.all([approvalHistory(db, sid, { purchaseId: id }), writes && draft ? db.select({ id: s.suppliers.id, label: s.suppliers.name }).from(s.suppliers).where(and(eq(s.suppliers.schoolId, sid), eq(s.suppliers.active, true))).orderBy(asc(s.suppliers.name)) : [],
    writes && draft ? refOptions(ctx, "departments") : [], writes && draft ? refOptions(ctx, "expenseCategories") : [], writes && draft ? db.select({ id: s.budgets.id, label: s.budgets.name }).from(s.budgets).where(eq(s.budgets.schoolId, sid)) : [],
    waiting ? deciders(db, sid, level, p.requestedBy, x.selfApproval) : [], p.budgetId ? db.select().from(s.budgets).where(and(eq(s.budgets.id, p.budgetId), eq(s.budgets.schoolId, sid))) : []]);
  const use = budget ? await budgetUse(db, sid, budget) : null;
  const may = decisionFor({ role: ctx.role, userId: ctx.user.id, support: !!ctx.supportBy }, { level, requestedBy: p.requestedBy, status: p.status }, x);
  const lowest = quotes[0]?.q.amount; const step = (s_: string, label: string, o: { danger?: boolean; reason?: string; required?: boolean } = {}) =>
    <ActionForm key={s_} action={purchaseStep} className="row"><input type="hidden" name="id" value={id} /><input type="hidden" name="step" value={s_} />{o.reason && <input name="reason" aria-label={o.reason} placeholder={o.reason} required={o.required} minLength={o.required ? 3 : undefined} maxLength={500} style={{ minWidth: "16rem" }} />}<Submit className={`btn slim ${o.danger ? "danger" : "primary"}`}>{label}</Submit></ActionForm>;
  return <><Head title={`${p.number} ${p.title}`} back="/app/purchasing" backLabel={t("Purchasing")} />
    <section className="card stack"><div className="row"><Status value={p.status} t={t} />{waiting && <span>{t("Needs")}: <b>{t(LEVEL_LABEL[level])}</b> ({money(amount)})</span>}</div>
      <dl className="facts"><div><dt>{t("Asked for by")}</dt><dd>{p.requestedName}</dd></div><div><dt>{t("Estimate")}</dt><dd>{money(p.estimate)}</dd></div><div><dt>{t("Chosen price")}</dt><dd>{chosen ? `${money(chosen.q.amount)} (${chosen.sup})` : "—"}</dd></div><div><dt>{t("Needed by")}</dt><dd>{p.neededBy ? fmtDay(p.neededBy, ctx.lang) : "—"}</dd></div>
        {p.description && <div className="wide"><dt>{t("What is needed, and why")}</dt><dd className="pre">{p.description}</dd></div>}{p.reason && <div className="wide"><dt>{t("Reason")}</dt><dd>{p.reason}</dd></div>}</dl>
      {budget && use && <p className={`note ${use.left - (waiting ? amount : 0) < 0 ? "warn" : ""}`}>{t("Budget")} <b>{budget.name}</b>: {money(budget.amount)}, {t("spent")} {money(use.spent)}, {t("approved, not paid")} {money(use.held)}, {t("left")} {money(use.left)}.{waiting && use.left - amount < 0 ? ` ${t("Approving this takes the budget over by")} ${money(amount - use.left)}.` : ""}</p>}
      {p.expenseId && <p className="note good">{t("Approved and recorded as an expense.")} <Link href={`/app/expenses/${p.expenseId}`}>{t("Open the expense to pay it")}</Link></p>}
      {waiting && (who.length ? <p className="small">{t("Can decide")}: {who.map((u) => u.name).join(", ")}</p> : <p className="note warn">{t("Nobody can approve this yet: the only person allowed asked for it. Another approver, or the policy under Approval limits and alerts, is needed.")}</p>)}
      {!ctx.supportBy && <div className="stack-s">
        {draft && writes && step("submit", t("Send for approval"))}
        {may.approve && [step("approve", t("Approve"), { reason: t("Note (optional)") }), step("reject", t("Reject"), { danger: true, reason: t("Why it is turned down"), required: true })]}
        {may.recommend && step("recommend", t("Recommend"), { reason: t("Note (optional)") })}
        {!may.approve && !may.recommend && waiting && may.why && <p className="muted small">{t(may.why)}</p>}
        {waiting && (p.requestedBy === ctx.user.id || ctx.role === "admin") && step("withdraw", t("Take back to change"))}
        {!["approved", "cancelled"].includes(p.status) && ["admin", "accountant", "proprietor"].includes(ctx.role) && step("cancel", t("Cancel request"), { danger: true, reason: t("Why it is cancelled"), required: true })}
      </div>}
    </section>
    <section className="card flush"><h2>{t("Quotations")}</h2><Table head={[t("Supplier"), { num: t("Price") }, t("Compared"), t("Valid until"), t("Reference"), t("Notes"), ""]} empty={t("No quotations yet. Add the prices suppliers gave you.")} rows={quotes.map(({ q, sup }) => [
      <b key="s">{sup}</b>, money(q.amount), q.amount === lowest ? <Badge key="c" value="good">{t("Lowest")}</Badge> : `+${money(q.amount - lowest!)} (${Math.round(((q.amount - lowest!) / (lowest! || 1)) * 100)}%)`,
      q.validUntil ? fmtDay(q.validUntil, ctx.lang) : "", q.reference ?? "", <span key="n" className="small">{q.notes}{q.fileId && <> <a href={`/files/${q.fileId}`}>{t("File")}</a></>}</span>,
      q.id === p.chosenQuoteId ? <Badge key="x" value="approved">{t("Chosen")}</Badge> : draft && writes ? <ActionForm key="x" action={chooseQuoteAction} className=""><input type="hidden" name="purchaseId" value={id} /><input type="hidden" name="quoteId" value={q.id} /><Submit className="btn slim">{t("Choose")}</Submit></ActionForm> : ""])} />
      {chosen && lowest !== undefined && chosen.q.amount > lowest && <p className="note warn" style={{ margin: "0 1rem 1rem" }}>{t("The chosen quotation is not the lowest. Say why in the request before sending it.")}</p>}</section>
    {draft && writes && <section className="card"><h2>{t("Add a quotation")}</h2>{suppliers.length ? <ActionForm action={addQuoteAction} resetOnOk><input type="hidden" name="purchaseId" value={id} /><div className="fields">
      <Select label={t("Supplier")} name="supplierId" required blank={t("Choose")} options={suppliers} /><Input label={t("Price")} name="amount" required inputMode="decimal" placeholder="0.00" />
      <Input label={t("Valid until")} name="validUntil" type="date" /><Input label={t("Reference")} name="reference" maxLength={120} /><div><label htmlFor="qf">{t("File")}</label><input id="qf" name="file" type="file" /></div><Area label={t("Notes")} name="notes" maxLength={1000} /></div>
      <div><Submit>{t("Add quotation")}</Submit></div></ActionForm> : <p className="muted">{t("Add the school's suppliers first.")} <Link href="/app/suppliers/new">{t("Add supplier")}</Link></p>}</section>}
    {draft && writes && <section className="card"><h2>{t("Change the request")}</h2><ActionForm action={savePurchaseAction}><input type="hidden" name="id" value={id} /><div className="fields">
      <Input label={t("Title")} name="title" required maxLength={200} defaultValue={p.title} /><Input label={t("Estimate")} name="estimate" inputMode="decimal" defaultValue={String(p.estimate)} />
      <Select label={t("Department")} name="departmentId" blank={t("None")} options={deps} defaultValue={p.departmentId ?? ""} /><Select label={t("Category")} name="categoryId" blank={t("None")} options={cats} defaultValue={p.categoryId ?? ""} />
      <Select label={t("Budget")} name="budgetId" blank={t("None")} options={budgets} defaultValue={p.budgetId ?? ""} /><Input label={t("Needed by")} name="neededBy" type="date" defaultValue={p.neededBy ?? ""} />
      <Area label={t("What is needed, and why")} name="description" maxLength={2000} defaultValue={p.description ?? ""} /></div><div><Submit>{t("Save request")}</Submit></div></ActionForm></section>}
    <section className="card flush"><h2>{t("Approval history")}</h2><DecisionList ctx={ctx} list={decisions} /></section>
    <section className="card flush"><h2>{t("Change history")}</h2><ChangeList ctx={ctx} entityId={id} /></section>
  </>;
}
