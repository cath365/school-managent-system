"use server";
import { smsReceipt } from "@/lib/sms";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, nextNumber, requireSchool, str, type Ctx } from "@/lib/core";
import { guard } from "@/lib/nav";
import { payslipFor } from "@/lib/money";
import { METHODS } from "@/lib/resources";
import { dueText, tellFamily } from "@/lib/family";
import { fmtMoney, isDay, isUuid, round2 } from "@/lib/format";

const amount = (raw: string, what: string) => {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter an amount such as 1500 or 1500.50.`);
  return Number(raw);
};
const day = (raw: string, what: string) => { if (!isDay(raw)) throw new UserError(`${what}: choose a valid date.`); return raw; };
const method = (raw: string) => { if (!(raw in METHODS)) throw new UserError("Choose how the money was paid."); return raw; };
const finish = () => revalidatePath("/app", "layout");
const lockSchool = (db: DB, sid: string) => db.execute(sql`select 1 from schools where id = ${sid} for update`);

async function makeInvoice(ctx: Ctx, db: DB, v: { studentId: string; title: string; termId: string | null; dueOn: string; discount: number; items: { label: string; amount: number }[] }) {
  const sum = round2(v.items.reduce((n, i) => n + i.amount, 0));
  if (v.discount > sum) throw new UserError("The discount is more than the invoice.");
  const [inv] = await db.insert(s.invoices).values({
    schoolId: ctx.sid, number: await nextNumber(db, ctx.sid, "invoice", "INV-"), studentId: v.studentId, title: v.title, termId: v.termId,
    issuedOn: ctx.today, dueOn: v.dueOn, discount: v.discount, total: round2(sum - v.discount),
  }).returning();
  await db.insert(s.invoiceItems).values(v.items.map((i) => ({ invoiceId: inv.id, ...i })));
  return inv;
}

const billed = (ctx: Ctx, db: DB, list: (typeof s.invoices.$inferSelect)[]) => tellFamily(db, { schoolId: ctx.sid, kind: "invoice", from: ctx.school.name, skip: ctx.user.id }, list.map((i) => ({ studentId: i.studentId, title: `${i.title}: ${fmtMoney(i.total, ctx.school.currency)}. ${dueText(i.dueOn, ctx.school.lang)}`, href: `/app/invoices/${i.id}` })));

/** Bills every active student in a class from the fee structure. Students already billed are skipped, so running it twice is safe. */
export const billClass = action(async (f) => {
  const ctx = await requireSchool(guard("invoices/new"));
  const termId = str(f, "term", 40); const classId = str(f, "class", 40); const title = str(f, "title", 120); const dueOn = day(str(f, "due", 10), "Due date");
  if (!isUuid(termId) || !isUuid(classId)) throw new UserError("Choose the term and the class.");
  if (!title) throw new UserError("Give the invoices a title.");
  const fees = await ctx.db.select({ amount: s.feeStructures.amount, label: s.feeTypes.name }).from(s.feeStructures).innerJoin(s.feeTypes, eq(s.feeTypes.id, s.feeStructures.feeTypeId))
    .where(and(eq(s.feeStructures.schoolId, ctx.sid), eq(s.feeStructures.termId, termId), eq(s.feeStructures.classId, classId)));
  if (!fees.length) throw new UserError("No fees are set for this class and term. Add them under Fee structure first.");
  const [made, skipped] = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await lockSchool(db, ctx.sid);
    const students = await db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, classId), eq(s.students.status, "active")));
    const done = new Set((await db.select({ id: s.invoices.studentId }).from(s.invoices)
      .where(and(eq(s.invoices.schoolId, ctx.sid), eq(s.invoices.termId, termId), eq(s.invoices.title, title), eq(s.invoices.cancelled, false)))).map((r) => r.id));
    const todo = students.filter((x) => !done.has(x.id));
    const made: (typeof s.invoices.$inferSelect)[] = []; for (const x of todo) made.push(await makeInvoice(ctx, db, { studentId: x.id, title, termId, dueOn, discount: 0, items: fees })); await billed(ctx, db, made);
    if (todo.length) await audit({ ...ctx, db }, "Created invoices", `${title}: ${todo.length}`);
    return [todo.length, students.length - todo.length];
  });
  finish();
  if (!made) throw new UserError(skipped ? "Every student in this class already has this invoice." : "No active students in this class yet.");
  return { ok: `${made} invoices created.${skipped ? ` ${skipped} students already had one.` : ""}` };
});

export const billStudent = action(async (f) => {
  const ctx = await requireSchool(guard("invoices/new")); const studentId = str(f, "student", 40);
  const [st] = isUuid(studentId) ? await ctx.db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.id, studentId), eq(s.students.schoolId, ctx.sid))) : [];
  if (!st) throw new UserError("Choose a student.");
  const title = str(f, "title", 120); if (!title) throw new UserError("Give the invoice a title.");
  const items = [0, 1, 2, 3, 4].flatMap((i) => {
    const label = str(f, `l${i}`, 120); const a = str(f, `a${i}`, 16);
    if (!label && !a) return [];
    if (!label) throw new UserError("Every amount needs a description.");
    return [{ label, amount: amount(a, label) }];
  });
  if (!items.length) throw new UserError("Add at least one line.");
  const dueOn = day(str(f, "due", 10), "Due date"); const discount = str(f, "discount", 16) ? amount(str(f, "discount", 16), "Discount") : 0;
  const [term] = await ctx.db.select().from(s.terms).where(and(eq(s.terms.schoolId, ctx.sid), eq(s.terms.isCurrent, true)));
  const inv = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; const i = await makeInvoice(ctx, db, { studentId, title, termId: term?.id ?? null, dueOn, discount, items });
    await billed(ctx, db, [i]); await audit({ ...ctx, db }, "Created an invoice", i.number); return i;
  });
  finish(); redirect(`/app/invoices/${inv.id}`);
});

export const receivePayment = action(async (f) => {
  const ctx = await requireSchool(guard("payments")); const id = str(f, "invoice", 40);
  if (!isUuid(id)) throw new UserError("This invoice no longer exists.");
  const sum = amount(str(f, "amount", 16), "Amount"); if (sum <= 0) throw new UserError("Enter an amount above zero.");
  const how = method(str(f, "method", 10)); const paidOn = day(str(f, "paidOn", 10), "Date");
  if (paidOn > ctx.today) throw new UserError("The payment date can't be in the future.");
  const pay = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [inv] = await db.select().from(s.invoices).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, ctx.sid))).for("update");
    if (!inv || inv.cancelled) throw new UserError("This invoice was cancelled or no longer exists.");
    const left = round2(inv.total - inv.paid);
    if (sum > left) throw new UserError(`Only ${fmtMoney(left, ctx.school.currency)} is left to pay on this invoice.`);
    const [p] = await db.insert(s.payments).values({
      schoolId: ctx.sid, invoiceId: id, studentId: inv.studentId, number: await nextNumber(db, ctx.sid, "receipt", "RCT-"), amount: sum, method: how,
      reference: str(f, "reference", 100) || null, paidOn, receivedBy: ctx.user.name,
    }).returning();
    await db.update(s.invoices).set({ paid: round2(inv.paid + sum) }).where(eq(s.invoices.id, id));
    await tellFamily(db, { schoolId: ctx.sid, kind: "paid", from: ctx.school.name, skip: ctx.user.id }, [{ studentId: inv.studentId, title: `${fmtMoney(sum, ctx.school.currency)}, ${p.number}`, href: `/app/receipts/${p.id}` }]);
    await audit({ ...ctx, db }, "Received a payment", `${p.number}, ${fmtMoney(sum, ctx.school.currency)}`);
    return p;
  });
  await smsReceipt(ctx.db, pay.id).catch((e) => console.error("receipt sms", e)); finish(); redirect(`/app/receipts/${pay.id}`);
});

export const voidPayment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const id = str(f, "id", 40); const why = str(f, "reason", 200);
  if (!why) throw new UserError("Write why this payment is being cancelled.");
  if (!isUuid(id)) throw new UserError("This payment no longer exists.");
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [p] = await db.update(s.payments).set({ voided: true, voidReason: why }).where(and(eq(s.payments.id, id), eq(s.payments.schoolId, ctx.sid), eq(s.payments.voided, false))).returning();
    if (!p) throw new UserError("This payment was already cancelled.");
    await db.update(s.invoices).set({ paid: sql`${s.invoices.paid} - ${p.amount}` }).where(eq(s.invoices.id, p.invoiceId));
    await audit({ ...ctx, db }, "Cancelled a payment", `${p.number}: ${why}`);
  });
  finish(); return { ok: "Payment cancelled. The invoice balance was put back." };
});

export const cancelInvoice = action(async (f) => {
  const ctx = await requireSchool(guard("payments")); const id = str(f, "id", 40);
  const [i] = isUuid(id) ? await ctx.db.update(s.invoices).set({ cancelled: true }).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, ctx.sid), eq(s.invoices.paid, 0), eq(s.invoices.cancelled, false))).returning() : [];
  if (!i) throw new UserError("An invoice with payments on it can't be cancelled. Cancel the payments first.");
  await audit(ctx, "Cancelled an invoice", i.number); finish(); return { ok: "Invoice cancelled." };
});

/* --------------------------------------------------------------------- payroll */

export const runPayroll = action(async (f) => {
  const ctx = await requireSchool(guard("payroll")); const month = str(f, "month", 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new UserError("Choose a month.");
  const n = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await lockSchool(db, ctx.sid);
    const [earlier] = await db.select({ id: s.payslips.id }).from(s.payslips).where(and(eq(s.payslips.schoolId, ctx.sid), isNull(s.payslips.paidOn), sql`${s.payslips.month} <> ${month}`, sql`${s.payslips.loanRepayment} > 0`)).limit(1);
    if (earlier) throw new UserError("Pay the open payslips of other months first, so loan repayments are counted correctly.");
    // Unpaid payslips are worked out again, so salary changes are picked up
    await db.delete(s.payslips).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.month, month), isNull(s.payslips.paidOn)));
    const paid = new Set((await db.select({ id: s.payslips.staffId }).from(s.payslips).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.month, month)))).map((r) => r.id));
    let made = 0;
    for (const st of await db.select().from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active")))) {
      if (paid.has(st.id) || st.basicSalary + st.allowances <= 0) continue;
      const [loan] = await db.select().from(s.loans).where(and(eq(s.loans.schoolId, ctx.sid), eq(s.loans.staffId, st.id), eq(s.loans.status, "active"))).orderBy(s.loans.issuedOn).limit(1);
      const slip = payslipFor(st, loan ?? null);
      if (slip.net < 0) throw new UserError(`${st.firstName} ${st.lastName}: deductions are more than the pay. Correct the staff record first.`);
      await db.insert(s.payslips).values({ schoolId: ctx.sid, staffId: st.id, month, ...slip, loanId: slip.loanRepayment ? loan.id : null });
      made++;
    }
    await audit({ ...ctx, db }, "Prepared payroll", `${month}: ${made}`);
    return made;
  });
  finish();
  if (!n) throw new UserError("No payslips to prepare. Add salaries to your staff records, or everyone has already been paid.");
  return { ok: `${n} payslips prepared.` };
});

export const payPayslips = action(async (f) => {
  const ctx = await requireSchool(guard("payroll")); const ids = f.getAll("pick").map(String).filter(isUuid);
  if (!ids.length) throw new UserError("Tick at least one payslip.");
  const how = method(str(f, "method", 10)); const paidOn = day(str(f, "paidOn", 10), "Date");
  const n = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const rows = await db.update(s.payslips).set({ paidOn, method: how }).where(and(eq(s.payslips.schoolId, ctx.sid), inArray(s.payslips.id, ids), isNull(s.payslips.paidOn))).returning();
    for (const r of rows) if (r.loanId && r.loanRepayment) {
      const [loan] = await db.select().from(s.loans).where(and(eq(s.loans.id, r.loanId), eq(s.loans.schoolId, ctx.sid))).for("update");
      if (!loan) continue;
      const repaid = Math.min(loan.amount, round2(loan.repaid + r.loanRepayment));
      await db.update(s.loans).set({ repaid, status: repaid >= loan.amount ? "settled" : loan.status }).where(eq(s.loans.id, loan.id));
    }
    await audit({ ...ctx, db }, "Paid salaries", `${rows.length} payslips`);
    return rows.length;
  });
  finish(); return { ok: `${n} payslips marked as paid.` };
});
