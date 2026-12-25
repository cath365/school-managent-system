import Link from "next/link";
import type { ReactNode } from "react";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { expenseStep } from "@/app/actions/oversight";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Table } from "@/components/ui";
import type { Ctx } from "@/lib/core";
import { EXPENSE_STATUS, METHODS } from "@/lib/resources";
import { LEVEL_LABEL, approvalHistory, deciders, decisionFor, getSettings, levelFor } from "@/lib/approvals";
import { ACTION_LABEL } from "@/lib/finance-audit";
import { history } from "@/lib/proprietor";
import { fmtMoment, fmtMoney } from "@/lib/format";

/* Parts of the money pages shared between them. Server components. */

export type Tile = { n: string | number; label: string; sub: string; href?: string; tone?: "coral" | "green" | "sky" | "blue" | "neutral" };
export function Tiles({ list }: { list: Tile[] }) {
  return <div className="tiles">{list.map((x) => { const c = `tile ${x.tone ?? "neutral"} ${String(x.n).length > 7 ? "long" : ""}`; const body = <><b>{x.n}</b><span>{x.label}</span><small>{x.sub}</small></>;
    return x.href ? <Link key={x.label} href={x.href} className={c}>{body}</Link> : <div key={x.label} className={c}>{body}</div>; })}</div>;
}
export const Status = ({ value, t }: { value: string; t: (x: string) => string }) => <Badge value={value}>{t(EXPENSE_STATUS[value] ?? value)}</Badge>;
export const DECISION: Record<string, string> = { submitted: "Sent for approval", recommended: "Recommended", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };
const DECISION_TONE: Record<string, string> = { submitted: "pending", recommended: "pending", approved: "approved", rejected: "rejected", cancelled: "cancelled" };

/** The approval decisions on an expense or a purchase request, oldest first. */
export function DecisionList({ ctx, list }: { ctx: Ctx; list: Awaited<ReturnType<typeof approvalHistory>> }) {
  const { t } = ctx;
  return <Table head={[t("When"), t("Who"), t("Decision"), t("Level"), { num: t("Amount") }, t("Reason")]} empty={t("Nothing decided yet.")} rows={list.map((d) => [
    fmtMoment(d.createdAt, ctx.tz, ctx.lang), <span key="w">{d.userName} <span className="muted small">({t(d.role === "admin" ? "Administrator" : d.role === "accountant" ? "Accountant" : d.role === "proprietor" ? "Proprietor" : d.role)})</span></span>,
    <Badge key="d" value={DECISION_TONE[d.decision] ?? ""}>{t(DECISION[d.decision] ?? d.decision)}</Badge>, d.level ? t(LEVEL_LABEL[d.level]) : "", fmtMoney(d.amount, d.currency), d.reason ?? ""])} />;
}

/** Every change made to one record, newest first. */
export async function ChangeList({ ctx, entityId }: { ctx: Ctx; entityId: string }) {
  const { t } = ctx; const h = await history(ctx, { entityId, per: 100 });
  return <Table head={[t("When"), t("Who"), t("What"), t("Before"), t("After")]} empty={t("No changes recorded.")} rows={h.rows.map((c) => [fmtMoment(c.createdAt, ctx.tz, ctx.lang), `${c.userName}`, t(ACTION_LABEL[c.action] ?? c.action), <Diff key="b" ctx={ctx} v={c.before} />, <Diff key="a" ctx={ctx} v={c.after} note={c.note} />])} />;
}
/** The names of the recorded fields, as people read them. */
const FIELD: Record<string, string> = { title: "Title", amount: "Amount", spentOn: "Date", receivedOn: "Date", reference: "Reference", method: "Paid by", status: "Status", level: "Level", paidAt: "Paid at", paidBy: "Payment recorded by",
  requestedName: "Asked for by", notes: "Notes", reason: "Reason", source: "Source", name: "Name", estimate: "Estimate", number: "Number", description: "Description", neededBy: "Needed by", startsOn: "From", endsOn: "To",
  approvalsOn: "Expense approvals", accountantLimit: "An accountant may approve up to", adminLimit: "An administrator may approve up to", selfApproval: "Someone may approve an expense they asked for themselves", largeExpense: "Large expense",
  unusualTimes: "Unusually high expense", overduePercent: "Overdue fees", waitingDays: "Days waiting", updatedBy: "Last changed by", active: "Active", phone: "Phone", email: "Email", contact: "Contact person" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i; const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** What a record held, as readable "field: value" pairs. Internal ids are left out: the record they point to is named elsewhere on the page. */
export function Diff({ ctx, v, note }: { ctx: Pick<Ctx, "t" | "tz" | "lang">; v: Record<string, unknown> | null; note?: string | null }) {
  const { t } = ctx;
  const show = (k: string, x: unknown): string => {
    if (x === null || x === undefined || x === "") return "—";
    if (typeof x === "boolean") return t(x ? "Yes" : "No");
    if (k === "status" && typeof x === "string") return t(EXPENSE_STATUS[x] ?? x);
    if (k === "method" && typeof x === "string") return t(METHODS[x] ?? x);
    if (k === "level" && typeof x === "number") return t(LEVEL_LABEL[x] ?? String(x));
    if (typeof x === "string" && MOMENT.test(x)) return fmtMoment(new Date(x), ctx.tz, ctx.lang);
    return typeof x === "object" ? JSON.stringify(x) : String(x);
  };
  const parts = Object.entries(v ?? {}).filter(([k, x]) => !(typeof x === "string" && UUID.test(x)) && !/Id$/.test(k) && k !== "requestedBy").map(([k, x]) => `${t(FIELD[k] ?? k)}: ${show(k, x)}`);
  return <span className="small">{parts.join(" · ")}{note ? <><br /><i>{note}</i></> : null}</span>;
}

const Step = ({ id, step, label, danger, reason, confirm }: { id: string; step: string; label: string; danger?: boolean; reason?: { label: string; required?: boolean }; confirm?: string }): ReactNode =>
  <ActionForm action={expenseStep} className="row" confirm={confirm}><input type="hidden" name="id" value={id} /><input type="hidden" name="step" value={step} />
    {reason && <input name="reason" aria-label={reason.label} placeholder={reason.label} required={reason.required} minLength={reason.required ? 3 : undefined} maxLength={500} style={{ minWidth: "16rem" }} />}
    <Submit className={`btn ${danger ? "danger" : "primary"} slim`}>{label}</Submit></ActionForm>;

/** The approval and payment of one expense, on its page: where it is, who can still decide it, the steps this person may take, and its histories. */
export async function ExpensePanel({ ctx, row }: { ctx: Ctx; row: typeof s.expenses.$inferSelect }) {
  const { t, db, sid } = ctx; const x = await getSettings(db, sid); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const level = row.level ?? levelFor(row.amount, x); const waiting = ["submitted", "pending"].includes(row.status);
  const [decisions, who, [reversal], [original], [purchase]] = await Promise.all([
    approvalHistory(db, sid, { expenseId: row.id, purchaseId: row.purchaseId }), waiting ? deciders(db, sid, level, row.requestedBy, x.selfApproval) : Promise.resolve([]),
    db.select({ id: s.expenses.id, title: s.expenses.title }).from(s.expenses).where(and(eq(s.expenses.reversalOf, row.id), eq(s.expenses.schoolId, sid))),
    row.reversalOf ? db.select({ id: s.expenses.id, title: s.expenses.title }).from(s.expenses).where(and(eq(s.expenses.id, row.reversalOf), eq(s.expenses.schoolId, sid))) : Promise.resolve([]),
    row.purchaseId ? db.select({ id: s.purchaseRequests.id, number: s.purchaseRequests.number }).from(s.purchaseRequests).where(and(eq(s.purchaseRequests.id, row.purchaseId), eq(s.purchaseRequests.schoolId, sid))) : Promise.resolve([]),
  ]);
  const may = decisionFor({ role: ctx.role, userId: ctx.user.id, support: !!ctx.supportBy }, { level, requestedBy: row.requestedBy, status: row.status }, x);
  const money_ = ["admin", "accountant"].includes(ctx.role) && !ctx.supportBy; const mine = row.requestedBy === ctx.user.id;
  const deciding = who; // everyone who may approve it at this level
  const steps: ReactNode[] = [];
  if (!ctx.supportBy) {
    if (["draft", "rejected"].includes(row.status) && (money_ || mine) && !row.reversalOf) steps.push(<Step key="s" id={row.id} step="submit" label={t("Send for approval")} />);
    if (may.approve) steps.push(<Step key="a" id={row.id} step="approve" label={t("Approve")} reason={{ label: t("Note (optional)") }} />, <Step key="r" id={row.id} step="reject" label={t("Reject")} danger reason={{ label: t("Why it is turned down"), required: true }} />);
    if (may.recommend) steps.push(<Step key="c" id={row.id} step="recommend" label={t("Recommend")} reason={{ label: t("Note (optional)") }} />);
    if (waiting && (mine || ctx.role === "admin")) steps.push(<Step key="w" id={row.id} step="withdraw" label={t("Take back to change")} />);
    if (row.status === "approved" && money_) steps.push(<Step key="p" id={row.id} step="paying" label={t("Mark as being paid")} reason={{ label: t("Cheque or transfer started (optional)") }} />);
    if (!["paid", "cancelled"].includes(row.status) && (money_ || mine || ctx.role === "proprietor")) steps.push(<Step key="x" id={row.id} step="cancel" label={t("Cancel expense")} danger reason={{ label: t("Why it is cancelled"), required: true }} confirm={t("Cancel this expense? It stays in the records as cancelled.")} />);
    if (row.status === "paid" && money_ && !row.reversalOf && !reversal) steps.push(<Step key="v" id={row.id} step="reverse" label={t("Reverse this expense")} danger reason={{ label: t("Why it is reversed"), required: true }} confirm={t("Reverse this expense? A new entry takes the same amount back today. The original stays as it was.")} />);
  }
  const payable = ["approved", "payment_pending"].includes(row.status) && money_;
  return <>
    <section className="card stack">
      <h2>{t("Approval and payment")}</h2>
      <div className="row"><Status value={row.status} t={t} />{waiting && <span>{t("Needs")}: <b>{t(LEVEL_LABEL[level])}</b> ({money(row.amount)})</span>}{row.paidAt && <span className="muted small">{t("Payment recorded by")} {row.paidBy}, {fmtMoment(row.paidAt, ctx.tz, ctx.lang)}</span>}</div>
      {!x.approvalsOn && row.status === "paid" && !decisions.length && <p className="muted small">{t("Recorded as paid when it was added, because expense approvals are off.")}</p>}
      {row.status === "approved" && <p className="note">{t("Approved is not paid. It counts as money out only once the payment is recorded below.")}</p>}
      {waiting && (deciding.length ? <p className="small">{t("Can decide")}: {deciding.map((p) => `${p.name} (${t(p.role === "admin" ? "Administrator" : p.role === "accountant" ? "Accountant" : "Proprietor")})`).join(", ")}</p> : <p className="note warn">{t("Nobody can approve this yet: the only person allowed asked for it. Another approver, or the policy under Approval limits and alerts, is needed.")}</p>)}
      {!may.approve && !may.recommend && waiting && may.why && <p className="muted small">{t(may.why)}</p>}
      {reversal && <p className="note">{t("Reversed by")} <Link href={`/app/expenses/${reversal.id}`}>{reversal.title}</Link></p>}
      {original && <p className="note">{t("This entry reverses")} <Link href={`/app/expenses/${original.id}`}>{original.title}</Link>. {row.reason}</p>}
      {purchase && <p className="small">{t("From purchase request")} <Link href={`/app/purchasing/${purchase.id}`}>{purchase.number}</Link></p>}
      {row.status === "cancelled" && row.reason && <p className="small"><b>{t("Cancelled")}:</b> {row.reason}</p>}
      {steps.length > 0 && <div className="stack-s">{steps}</div>}
      {payable && <ActionForm action={expenseStep} className="stack"><h3>{t("Record the payment")}</h3><input type="hidden" name="id" value={row.id} /><input type="hidden" name="step" value="pay" />
        <div className="fields">
          <div><label htmlFor="pm">{t("Paid by")}<span className="req" aria-hidden> *</span></label><select id="pm" name="method" required defaultValue={row.method ?? ""}><option value="">{t("Choose")}</option>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
          <div><label htmlFor="pr">{t("Reference")}</label><input id="pr" name="reference" maxLength={120} defaultValue={row.reference ?? ""} /><p className="hint">{t("Cheque, transfer or transaction number. Needed for anything but cash.")}</p></div>
          <div><label htmlFor="pd">{t("Paid on")}<span className="req" aria-hidden> *</span></label><input id="pd" name="paidOn" type="date" required max={ctx.today} defaultValue={ctx.today} /></div>
          <div><label htmlFor="pf">{t("Receipt")}</label><input id="pf" name="file" type="file" /></div>
        </div><div><Submit>{t("Record payment")}</Submit></div></ActionForm>}
    </section>
    <section className="card flush"><h2>{t("Approval history")}</h2><DecisionList ctx={ctx} list={decisions} /></section>
    <section className="card flush"><h2>{t("Change history")}</h2><ChangeList ctx={ctx} entityId={row.id} /></section>
  </>;
}
