"use server";
import { smsReceipt } from "@/lib/sms";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, nextNumber, requireSchool, str, type Ctx } from "@/lib/core";
import { guard } from "@/lib/nav";
import { payslipFor } from "@/lib/money";
import { PAYROLL_TAX, rulesFor, taxOn } from "@/lib/paye";
import { METHODS } from "@/lib/resources";
import { dueText, tellFamily } from "@/lib/family";
import { cancelInvoiceRecord, recordReceipt, voidReceipt } from "@/lib/fees";
import { chargeType } from "@/lib/charges";
import { countExtras, termExtras } from "@/lib/extras";
import { discountTotal, type Discount } from "@/lib/discounts";
import { discountMaker } from "@/lib/plans";
import { fmtMoney, isDay, isUuid, round2 } from "@/lib/format";

const amount = (raw: string, what: string) => {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter an amount such as 1500 or 1500.50.`);
  return Number(raw);
};
const day = (raw: string, what: string) => { if (!isDay(raw)) throw new UserError(`${what}: choose a valid date.`); return raw; };
const method = (raw: string) => { if (!(raw in METHODS)) throw new UserError("Choose how the money was paid."); return raw; };
const finish = () => revalidatePath("/app", "layout");
const lockSchool = (db: DB, sid: string) => db.execute(sql`select 1 from schools where id = ${sid} for update`);

/** Makes one invoice. Its discounts are the bursaries and sibling discount worked out for it, and any amount typed in. */
async function makeInvoice(ctx: Ctx, db: DB, v: { studentId: string; title: string; termId: string | null; dueOn: string; discounts: Discount[]; items: { label: string; amount: number; category: string }[] }) {
  const sum = round2(v.items.reduce((n, i) => n + i.amount, 0)); const discount = discountTotal(v.discounts);
  if (discount > sum) throw new UserError("The discount is more than the invoice.");
  const [inv] = await db.insert(s.invoices).values({
    schoolId: ctx.sid, number: await nextNumber(db, ctx.sid, "invoice", "INV-"), studentId: v.studentId, title: v.title, termId: v.termId,
    issuedOn: ctx.today, dueOn: v.dueOn, discount, discounts: v.discounts, total: round2(sum - discount),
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
  const fees = await ctx.db.select({ amount: s.feeStructures.amount, label: s.feeTypes.name, category: s.feeTypes.category }).from(s.feeStructures).innerJoin(s.feeTypes, eq(s.feeTypes.id, s.feeStructures.feeTypeId))
    .where(and(eq(s.feeStructures.schoolId, ctx.sid), eq(s.feeStructures.termId, termId), eq(s.feeStructures.classId, classId)));
  if (!fees.length) throw new UserError("No fees are set for this class and term. Add them under Fee structure first.");
  const [term] = await ctx.db.select().from(s.terms).where(and(eq(s.terms.id, termId), eq(s.terms.schoolId, ctx.sid))); if (!term) throw new UserError("Choose the term and the class.");
  // Boarding and bus fares too, unless the class's fees already have a line of that kind
  const extras = f.get("extras") === "on"; const has = new Set(fees.map((x) => x.category)); const cut = f.get("discounts") === "on";
  const [made, skipped, off] = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await lockSchool(db, ctx.sid);
    const students = await db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, classId), eq(s.students.status, "active")));
    const done = new Set((await db.select({ id: s.invoices.studentId }).from(s.invoices)
      .where(and(eq(s.invoices.schoolId, ctx.sid), eq(s.invoices.termId, termId), eq(s.invoices.title, title), eq(s.invoices.cancelled, false)))).map((r) => r.id));
    const todo = students.filter((x) => !done.has(x.id)); const more = extras && todo.length ? await termExtras(db, ctx.school, term, todo.map((x) => x.id)) : new Map();
    const off = cut ? await discountMaker(db, ctx.school, term, todo.map((x) => x.id), ctx.today) : () => [];
    const made: (typeof s.invoices.$inferSelect)[] = [];
    for (const x of todo) { const items = [...fees, ...(more.get(x.id) ?? []).filter((e: { category: string }) => !has.has(e.category))]; made.push(await makeInvoice(ctx, db, { studentId: x.id, title, termId, dueOn, discounts: off(x.id, items), items })); }
    await billed(ctx, db, made);
    if (todo.length) await audit({ ...ctx, db }, "Created invoices", `${title}: ${todo.length}`);
    return [todo.length, students.length - todo.length, made.filter((i) => i.discount > 0).length];
  });
  finish();
  if (!made) throw new UserError(skipped ? "Every student in this class already has this invoice." : "No active students in this class yet.");
  return { ok: `${made} invoices created.${skipped ? ` ${skipped} students already had one.` : ""}${cut && off ? ` ${off} ${ctx.t(off === 1 ? "has a bursary or sibling discount." : "have a bursary or sibling discount.")}` : ""}` };
});

/** Bills boarding and bus fares on their own, for students who board or ride this term and have no line of that kind yet:
    those who started later, or classes billed without them. Running it twice is safe. */
export const billExtras = action(async (f) => {
  const ctx = await requireSchool(guard("invoices/new")); const termId = str(f, "term", 40); const title = str(f, "title", 120); const dueOn = day(str(f, "due", 10), "Due date");
  const [term] = isUuid(termId) ? await ctx.db.select().from(s.terms).where(and(eq(s.terms.id, termId), eq(s.terms.schoolId, ctx.sid))) : []; if (!term) throw new UserError("Choose the term.");
  if (!title) throw new UserError("Give the invoices a title.");
  const n = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await lockSchool(db, ctx.sid); const todo = await termExtras(db, ctx.school, term); const c = countExtras(todo);
    const off = f.get("discounts") === "on" ? await discountMaker(db, ctx.school, term, [...todo.keys()], ctx.today) : () => [];
    const made: (typeof s.invoices.$inferSelect)[] = []; for (const [studentId, items] of todo) made.push(await makeInvoice(ctx, db, { studentId, title, termId: term.id, dueOn, discounts: off(studentId, items), items }));
    await billed(ctx, db, made); if (made.length) await audit({ ...ctx, db }, "Billed boarding and bus fares", `${title}: ${made.length}`); return c;
  });
  finish();
  if (!n.students) throw new UserError("Everyone who boards or rides the bus this term is already billed for it.");
  return { ok: `${n.students} ${ctx.t(n.students === 1 ? "invoice created" : "invoices created")}: ${n.boarding} ${ctx.t("for boarding")}, ${n.transport} ${ctx.t("for bus fares")}.` };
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
    return [{ label, amount: amount(a, label), category: chargeType(str(f, `c${i}`, 20)) }];
  });
  if (!items.length) throw new UserError("Add at least one line.");
  const dueOn = day(str(f, "due", 10), "Due date"); const discount = str(f, "discount", 16) ? amount(str(f, "discount", 16), "Discount") : 0;
  const [term] = await ctx.db.select().from(s.terms).where(and(eq(s.terms.schoolId, ctx.sid), eq(s.terms.isCurrent, true)));
  const inv = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await lockSchool(db, ctx.sid);
    const auto = f.get("discounts") === "on" ? (await discountMaker(db, ctx.school, term ?? null, [studentId], ctx.today))(studentId, items) : [];
    const typed: Discount[] = discount > 0 ? [{ kind: "manual", amount: discount }] : [];
    const i = await makeInvoice(ctx, db, { studentId, title, termId: term?.id ?? null, dueOn, discounts: [...auto, ...typed], items });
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
  const pay = await recordReceipt(ctx, { invoiceId: id, amount: sum, method: how, reference: str(f, "reference", 100) || null, paidOn });
  await smsReceipt(ctx.db, pay.id).catch((e) => console.error("receipt sms", e)); finish(); redirect(`/app/receipts/${pay.id}`);
});

export const voidPayment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const id = str(f, "id", 40); const why = str(f, "reason", 200);
  if (!why) throw new UserError("Write why this payment is being cancelled.");
  if (!isUuid(id)) throw new UserError("This payment no longer exists.");
  await voidReceipt(ctx, id, why);
  finish(); return { ok: "Payment cancelled. The invoice balance was put back." };
});

export const cancelInvoice = action(async (f) => {
  const ctx = await requireSchool(guard("payments")); const id = str(f, "id", 40);
  if (!isUuid(id)) throw new UserError("An invoice with payments on it can't be cancelled. Cancel the payments first.");
  await cancelInvoiceRecord(ctx, id); finish(); return { ok: "Invoice cancelled." };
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
    let made = 0; const tax = taxOn(ctx.school) ? rulesFor(month, ctx.platform.payrollTax).rules : null;
    for (const st of await db.select().from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active")))) {
      if (paid.has(st.id) || st.basicSalary + st.allowances <= 0) continue;
      const [loan] = await db.select().from(s.loans).where(and(eq(s.loans.schoolId, ctx.sid), eq(s.loans.staffId, st.id), eq(s.loans.status, "active"))).orderBy(s.loans.issuedOn).limit(1);
      const slip = payslipFor(st, loan ?? null, tax);
      if (slip.net < 0) throw new UserError(`${st.firstName} ${st.lastName}: deductions and taxes are more than the pay. Correct the staff record first.`);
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

/** Whether payslips take off PAYE, NAPSA and NHIMA. Payslips already prepared change only when they are worked out again. */
export const savePayrollTax = action(async (f) => {
  const ctx = await requireSchool(guard("payroll")); const v = str(f, "payrollTax", 4);
  if (!(v in PAYROLL_TAX)) throw new UserError("Choose whether payslips take off PAYE, NAPSA and NHIMA.");
  await ctx.db.update(s.schools).set({ payrollTax: v }).where(eq(s.schools.id, ctx.sid));
  await audit(ctx, "Changed payroll taxes", v); finish();
  return { ok: "Saved. Unpaid payslips change when you work them out again." };
});
