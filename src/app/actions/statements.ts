"use server";
import { revalidatePath } from "next/cache";
import { UserError, action, audit, requireOwner, requireSchool, str, underLimit } from "@/lib/core";
import { fmtMoney, isUuid } from "@/lib/format";
import { cancelPayment, cancelStatement, decidePayment, issueMonth, issueStatement, recordPayment, reportPayment } from "@/lib/statements";

/* Monthly statements: the platform owner issues them and records what was paid; a school's administrator reports a payment, or pays by phone (in momo actions). */
const amountOf = (f: FormData) => { const raw = str(f, "amount", 16); if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError("Amount: enter an amount such as 150 or 150.50."); return Number(raw); };
const idOf = (f: FormData, k: string, what = "This statement no longer exists.") => { const id = str(f, k, 40); if (!isUuid(id)) throw new UserError(what); return id; };
const owner = () => revalidatePath("/platform", "layout");

export const issueStatements = action(async (f) => {
  const { db, user } = await requireOwner(); const month = str(f, "month", 7), dueOn = str(f, "dueOn", 10), school = str(f, "school", 40);
  if (school && !isUuid(school)) throw new UserError("Choose a school.");
  if (!(await underLimit("statements:issue", 10, 10))) throw new UserError("Statements were made several times just now. Wait a few minutes.");
  const r = await issueMonth(db, { month, schoolId: school || null, dueOn, by: user });
  await audit({ db, user }, "Issued commission statements", `${month}${school ? `, school ${school}` : ", every school"}: ${r.made.length} made, ${r.skipped.length} skipped`);
  owner();
  if (!r.made.length && !r.skipped.length) return { ok: `Nothing to bill for ${month}: no school has commission waiting.` };
  return { ok: `${r.made.length} statement${r.made.length === 1 ? "" : "s"} made for ${month}.${r.skipped.length ? ` Not made: ${r.skipped.map((x) => x.why).join(" ")}` : ""}` };
});
export const issueOneStatement = action(async (f) => {
  const { db, user } = await requireOwner(); const school = idOf(f, "school", "Choose a school.");
  const st = await issueStatement(db, { schoolId: school, month: str(f, "month", 7), currency: str(f, "currency", 3).toUpperCase(), dueOn: str(f, "dueOn", 10), by: user });
  owner(); return { ok: st ? `${st.number} made: ${fmtMoney(st.total, st.currency)}.` : "Nothing to bill for that month." };
});
export const recordStatementPayment = action(async (f) => {
  const { db, user } = await requireOwner();
  const st = await recordPayment(db, { statementId: idOf(f, "statement"), amount: amountOf(f), method: str(f, "method", 10), reference: str(f, "reference", 100) || null, paidOn: str(f, "paidOn", 10), by: user });
  owner(); return { ok: st.status === "settled" ? `${st.number} is paid in full.` : `Recorded. ${fmtMoney(st.total - st.paid, st.currency)} is still to pay.` };
});
export const answerStatementPayment = action(async (f) => {
  const { db, user } = await requireOwner(); const approve = str(f, "decision", 10) === "approve";
  const r = await decidePayment(db, { paymentId: idOf(f, "id", "This payment no longer exists."), approve, note: str(f, "note", 300), by: user });
  owner(); return { ok: approve ? (r.st.status === "settled" ? `Confirmed. ${r.st.number} is paid in full.` : "Confirmed.") : "Turned down. The school is told why." };
});
export const takeBackStatementPayment = action(async (f) => {
  const { db, user } = await requireOwner();
  const st = await cancelPayment(db, { paymentId: idOf(f, "id", "This payment no longer exists."), why: str(f, "why", 300), by: user });
  owner(); return { ok: `Taken back. ${st.number} has ${fmtMoney(st.total - st.paid, st.currency)} to pay.` };
});
export const cancelStatementAction = action(async (f) => {
  const { db, user } = await requireOwner();
  const st = await cancelStatement(db, { statementId: idOf(f, "statement"), why: str(f, "why", 300), by: user });
  owner(); return { ok: `${st.number} was cancelled. Its payments can be billed again.` };
});

export const reportStatementPayment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true });
  if (ctx.supportBy) throw new UserError("Payments can't be reported during a support visit. Record it from the platform instead.");
  const id = idOf(f, "statement");
  await reportPayment(ctx.db, { schoolId: ctx.sid, statementId: id, amount: amountOf(f), method: str(f, "method", 10), reference: str(f, "reference", 100), paidOn: str(f, "paidOn", 10), by: ctx.user });
  revalidatePath(`/app/statements/${id}`); return { ok: "Thank you. We check the payment and confirm it here." };
});
