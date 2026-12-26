import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { notifyRoles } from "./alerts";
import { tellFamily } from "./family";
import { addDays, fmtDay, fmtMoney, today as todayIn } from "./format";
import { translator } from "./i18n";
import { sendSms, smsAuto } from "./sms";
import { REMIND_BEFORE, awardCovers, discountsFor, familyOrder, feeRules, planState, siblingPercent, toRemind, type Award, type Covers, type Discount, type Part } from "./discounts";

type School = { id: string; feeRules: unknown };
type Term = { id: string; startsOn: string; endsOn: string } | null;

/**
 * Everything needed to work out the bursaries and sibling discount of each student about to be billed, read once for the whole class.
 * Returns a function from a student and the lines of their new invoice to its discounts.
 * A fixed bursary gives its amount once a term, so invoices without a term only get percentage bursaries.
 */
export async function discountMaker(db: DB, school: School, term: Term, studentIds: string[], today: string) {
  const rules = feeRules(school.feeRules); const none = () => [] as Discount[];
  if (!studentIds.length) return none;
  const [from, to] = term ? [term.startsOn, term.endsOn] : [today, today];
  const awards = (await db.select().from(s.bursaries).where(and(eq(s.bursaries.schoolId, school.id), inArray(s.bursaries.studentId, studentIds))))
    .filter((a) => awardCovers(a, from, to) && (term || a.kind === "percent"));
  // What fixed bursaries already gave this term, on invoices not cancelled
  const used = new Map<string, number>();
  if (term && awards.some((a) => a.kind === "amount")) {
    const rows = await db.select({ d: s.invoices.discounts }).from(s.invoices).where(and(eq(s.invoices.schoolId, school.id), eq(s.invoices.termId, term.id), eq(s.invoices.cancelled, false), inArray(s.invoices.studentId, [...new Set(awards.filter((a) => a.kind === "amount").map((a) => a.studentId))])));
    for (const r of rows) for (const d of r.d ?? []) if (d.awardId) used.set(d.awardId, (used.get(d.awardId) ?? 0) + d.amount);
  }
  // Each student's place in the family, among the active children of the same parent
  const place = new Map<string, number>();
  if (rules.sibling.some((n) => n > 0)) {
    const mine = await db.select({ parentId: s.students.parentId }).from(s.students).where(and(eq(s.students.schoolId, school.id), inArray(s.students.id, studentIds), isNotNull(s.students.parentId)));
    const parents = [...new Set(mine.map((m) => m.parentId!))];
    if (parents.length) {
      const kids = await db.select({ id: s.students.id, parentId: s.students.parentId, level: s.classes.level, birthDate: s.students.birthDate, admissionNo: s.students.admissionNo }).from(s.students).leftJoin(s.classes, eq(s.classes.id, s.students.classId))
        .where(and(eq(s.students.schoolId, school.id), eq(s.students.status, "active"), inArray(s.students.parentId, parents)));
      const by = new Map<string, typeof kids>(); for (const k of kids) by.set(k.parentId!, [...(by.get(k.parentId!) ?? []), k]);
      for (const fam of by.values()) familyOrder(fam).forEach((k, i) => place.set(k.id, i + 1));
    }
  }
  return (studentId: string, items: { category: string; amount: number }[]) => {
    const mineAwards: (Award & { used: number })[] = awards.filter((a) => a.studentId === studentId).map((a) => ({ id: a.id, name: a.name, kind: a.kind === "amount" ? "amount" : "percent", value: a.value, covers: a.covers === "all" ? "all" : "fees", used: used.get(a.id) ?? 0 }));
    const p = place.get(studentId) ?? 1; const pct = siblingPercent(rules, p);
    const out = discountsFor(items, { awards: mineAwards, sibling: pct > 0 ? { percent: pct, place: p, covers: rules.siblingCovers as Covers } : null, together: rules.together });
    for (const d of out) if (d.awardId) used.set(d.awardId, (used.get(d.awardId) ?? 0) + d.amount); // a second invoice in the same run
    return out;
  };
}

/** The payment plans of some invoices, each with its parts in order. */
export async function plansOf(db: DB, sid: string, invoiceIds: string[]) {
  if (!invoiceIds.length) return new Map<string, { plan: typeof s.paymentPlans.$inferSelect; parts: (typeof s.planParts.$inferSelect)[] }>();
  const plans = await db.select().from(s.paymentPlans).where(and(eq(s.paymentPlans.schoolId, sid), inArray(s.paymentPlans.invoiceId, invoiceIds)));
  const parts = plans.length ? await db.select().from(s.planParts).where(inArray(s.planParts.planId, plans.map((p) => p.id))).orderBy(asc(s.planParts.n)) : [];
  return new Map(plans.map((plan) => [plan.invoiceId, { plan, parts: parts.filter((x) => x.planId === plan.id) }]));
}
export const partsOf = (parts: { n: number; dueOn: string; amount: number }[]): Part[] => parts.map((p) => ({ n: p.n, dueOn: p.dueOn, amount: p.amount }));

/** The words of a reminder, in the school's language. */
function reminderText(lang: string, currency: string, x: { child?: string; amount: number; dueOn: string; late: boolean; owed: number }) {
  const t = translator(lang); const money = (n: number) => fmtMoney(n, currency);
  return x.late ? `${t("A payment plan part was missed")}: ${money(x.amount)}, ${t("due on")} ${fmtDay(x.dueOn, lang)}. ${t("Still to pay on this invoice")}: ${money(x.owed)}.`
    : `${t("Payment plan")}: ${money(x.amount)} ${t("is due on")} ${fmtDay(x.dueOn, lang)}.`;
}

/**
 * Reminds families of plan parts due within a few days, and of parts missed, once each. Runs at most once an hour for a school,
 * asked by the pages people have open (lib: alerts/check), or straight away with force. Returns how many reminders went out.
 */
export async function remindPlans(db: DB, schoolId: string, force = false) {
  const [x] = force ? await db.update(s.schools).set({ remindersAt: new Date() }).where(eq(s.schools.id, schoolId)).returning()
    : await db.update(s.schools).set({ remindersAt: new Date() }).where(and(eq(s.schools.id, schoolId), or(isNull(s.schools.remindersAt), sql`${s.schools.remindersAt} < now() - interval '1 hour'`))).returning();
  if (!x) return 0;
  const today = todayIn(x.timezone); const soon = addDays(today, REMIND_BEFORE);
  // Plans with a part that may need a word: due soon or missed, and not told yet
  const open = await db.selectDistinct({ planId: s.planParts.planId }).from(s.planParts).innerJoin(s.paymentPlans, eq(s.paymentPlans.id, s.planParts.planId)).innerJoin(s.invoices, eq(s.invoices.id, s.paymentPlans.invoiceId))
    .where(and(eq(s.planParts.schoolId, schoolId), lte(s.planParts.dueOn, soon), or(isNull(s.planParts.toldBefore), isNull(s.planParts.toldLate)), eq(s.invoices.cancelled, false), sql`${s.invoices.paid} < ${s.invoices.total}`));
  if (!open.length) return 0;
  const rows = await db.select({ part: s.planParts, plan: s.paymentPlans, inv: s.invoices, child: s.students.firstName, phone: s.parents.phone }).from(s.planParts).innerJoin(s.paymentPlans, eq(s.paymentPlans.id, s.planParts.planId))
    .innerJoin(s.invoices, eq(s.invoices.id, s.paymentPlans.invoiceId)).innerJoin(s.students, eq(s.students.id, s.invoices.studentId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
    .where(inArray(s.planParts.planId, open.map((o) => o.planId))).orderBy(asc(s.planParts.planId), asc(s.planParts.n));
  const by = new Map<string, typeof rows>(); for (const r of rows) by.set(r.plan.id, [...(by.get(r.plan.id) ?? []), r]);
  const tell: { studentId: string; title: string; href: string }[] = []; const texts: { to: string | null; body: string; kind: string; ref: string }[] = []; let late = 0;
  for (const list of by.values()) {
    const { inv, plan } = list[0]; const owed = Math.max(0, inv.total - inv.paid);
    const st = planState(partsOf(list.map((r) => r.part)), inv.paid - plan.paidBefore, today).map((p, i) => ({ ...p, toldBefore: list[i].part.toldBefore, toldLate: list[i].part.toldLate }));
    for (const w of toRemind(st, today, soon)) {
      const r = list.find((y) => y.part.n === w.n)!; const col = w.late ? s.planParts.toldLate : s.planParts.toldBefore;
      // Claim the reminder first, so two runs at once send it once
      const [won] = await db.update(s.planParts).set(w.late ? { toldLate: today } : { toldBefore: today }).where(and(eq(s.planParts.id, r.part.id), isNull(col))).returning({ id: s.planParts.id });
      if (!won) continue; if (w.late) late++;
      const left = st.find((p) => p.n === w.n)!; const amount = Math.round((left.amount - left.paid) * 100) / 100;
      tell.push({ studentId: inv.studentId, title: reminderText(x.lang, x.currency, { amount, dueOn: r.part.dueOn, late: w.late, owed }), href: `/app/invoices/${inv.id}` });
      texts.push({ to: r.phone, kind: "reminder", ref: `plan:${r.part.id}:${w.late ? "late" : "soon"}`, body: `${x.name}: ${r.child}. ${reminderText(x.lang, x.currency, { amount, dueOn: r.part.dueOn, late: w.late, owed })}` });
    }
  }
  if (tell.length) await tellFamily(db, { schoolId, kind: "plan", from: x.name }, tell);
  if (texts.length && smsAuto(x.sms).plans) await sendSms(db, x, texts, "Payment plans", true).catch((e) => console.error("plan sms", e));
  if (late) await notifyRoles(db, { schoolId, kind: "plan", title: `${late} ${translator(x.lang)(late === 1 ? "payment plan part was missed" : "payment plan parts were missed")}`, from: x.name }, ["admin", "accountant"], "/app/payment-plans?show=missed");
  return tell.length;
}
