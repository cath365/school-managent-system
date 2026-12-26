/**
 * Bursaries, sibling discounts and payment plans. Pure functions, covered by tests.
 *
 * - A bursary belongs to one student: a percentage of the fees, or a fixed amount each term.
 * - Sibling discounts follow the school's rules: children who share a parent record are put in order, eldest first
 *   (highest class, then date of birth). The first pays in full; the second, third, and fourth and later get the school's percentages.
 * - "fees" means the lines of kind School fees (tuition); "all" means every line of the invoice.
 * - A payment plan splits what was still owed on an invoice into parts with their own dates. Money paid on the
 *   invoice after the plan was made pays the parts in order.
 */
import { round2 } from "./format";

export type Covers = "fees" | "all";
export type FeeRules = { sibling?: number[]; siblingCovers?: Covers; together?: boolean };
export type DiscountKind = "bursary" | "sibling" | "manual";
/** One discount on an invoice, with how much it took off each kind of charge (so commission is worked out on what was really charged). */
export type Discount = { kind: DiscountKind; amount: number; name?: string; awardId?: string; percent?: number; place?: number; byType?: Record<string, number> };
export type Award = { id: string; name: string; kind: "percent" | "amount"; value: number; covers: Covers };
type Line = { category: string; amount: number };

const cents = (n: number) => Math.round(n * 100);
const PLACE_MAX = 3; // the school sets the 2nd, 3rd, and 4th-and-later

/** The school's sibling rules, cleaned: up to three percentages from 0 to 100. */
export function feeRules(raw: unknown): Required<FeeRules> {
  const x = (raw && typeof raw === "object" ? raw : {}) as FeeRules;
  const sibling = (Array.isArray(x.sibling) ? x.sibling : []).slice(0, PLACE_MAX).map((n) => (Number.isFinite(n) ? Math.min(100, Math.max(0, Number(n))) : 0));
  return { sibling, siblingCovers: x.siblingCovers === "all" ? "all" : "fees", together: x.together === true };
}
export const siblingsOn = (r: Required<FeeRules>) => r.sibling.some((n) => n > 0);

/** The sibling percentage for a child's place in the family (1 = eldest, who pays in full). */
export function siblingPercent(r: Required<FeeRules>, place: number) {
  if (place < 2 || !r.sibling.length) return 0;
  return r.sibling[Math.min(place - 2, r.sibling.length - 1)] ?? 0;
}

/** Puts a family's children in order, eldest first: highest class, then date of birth, then admission number. */
export function familyOrder<T extends { id: string; level: number | null; birthDate: string | null; admissionNo: string }>(kids: T[]) {
  return [...kids].sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || (a.birthDate ?? "9999").localeCompare(b.birthDate ?? "9999") || a.admissionNo.localeCompare(b.admissionNo));
}

/** Whether a bursary applies to a term (or to a day, for an invoice that has no term). */
export const awardCovers = (a: { fromDay: string; untilDay: string | null }, from: string, to: string) => a.fromDay <= to && (!a.untilDay || a.untilDay >= from);

/**
 * The discounts on one new invoice. Bursaries come first, then the sibling discount, each taken from what is left of the lines it covers,
 * so together they never take more than those lines. A fixed bursary gives at most its amount across the term: `used` is what earlier
 * invoices of the term already took. Unless the school allows both, a student with a bursary gets only the larger of the two.
 */
export function discountsFor(items: Line[], o: { awards: (Award & { used: number })[]; sibling: { percent: number; place: number; covers: Covers } | null; together: boolean }): Discount[] {
  const left = items.map((l) => ({ category: l.category, c: Math.max(0, cents(l.amount)) }));
  const take = (covers: Covers, want: (base: number) => number): { amount: number; byType: Record<string, number> } | null => {
    const lines = left.filter((l) => covers === "all" || l.category === "fees"); const base = lines.reduce((n, l) => n + l.c, 0);
    const c = Math.min(base, Math.max(0, Math.round(want(base)))); if (c <= 0) return null;
    const byType: Record<string, number> = {}; let given = 0;
    lines.forEach((l, i) => { const part = i === lines.length - 1 ? c - given : Math.floor((c * l.c) / base); given += part; l.c -= part; byType[l.category] = (byType[l.category] ?? 0) + part; });
    return { amount: c / 100, byType: Object.fromEntries(Object.entries(byType).filter(([, v]) => v > 0).map(([k, v]) => [k, v / 100])) };
  };
  const plan = (withSibling: boolean, withAwards: boolean) => {
    const snapshot = left.map((l) => l.c); const out: Discount[] = [];
    if (withAwards) for (const a of o.awards) {
      const got = take(a.covers, (base) => (a.kind === "percent" ? (base * Math.min(100, a.value)) / 100 : cents(a.value) - cents(a.used)));
      if (got) out.push({ kind: "bursary", name: a.name, awardId: a.id, ...(a.kind === "percent" && { percent: a.value }), ...got });
    }
    if (withSibling && o.sibling && o.sibling.percent > 0) {
      const got = take(o.sibling.covers, (base) => (base * o.sibling!.percent) / 100);
      if (got) out.push({ kind: "sibling", percent: o.sibling.percent, place: o.sibling.place, ...got });
    }
    const total = out.reduce((n, d) => n + cents(d.amount), 0); left.forEach((l, i) => (l.c = snapshot[i])); return { out, total };
  };
  if (o.together || !o.awards.length || !o.sibling?.percent) return plan(true, true).out;
  const awards = plan(false, true), sibling = plan(true, false);
  return sibling.total > awards.total ? sibling.out : awards.out;
}

export const discountTotal = (d: Discount[]) => round2(d.reduce((n, x) => n + x.amount, 0));

/** Invoice lines after the discounts that say which lines they lowered; other discounts lower every line alike, as before. */
export function netLines(items: Line[], discounts: Discount[]) {
  const lines = items.map((l) => ({ category: l.category, amount: l.amount })); let spread = 0;
  for (const d of discounts) {
    if (!d.byType) { spread += d.amount; continue; }
    for (const [type, amt] of Object.entries(d.byType)) {
      let c = cents(amt);
      for (const l of lines) if (l.category === type && c > 0) { const off = Math.min(cents(l.amount), c); l.amount = (cents(l.amount) - off) / 100; c -= off; }
    }
  }
  return { lines, spread: round2(spread) };
}

/* ------------------------------------------------------------- payment plans */

export type Part = { n: number; dueOn: string; amount: number };
export type PartState = Part & { paid: number; state: "paid" | "part" | "due" | "missed" };

/** Splits an amount into equal parts a month apart, the last part taking the cents left over. */
export function splitPlan(owed: number, parts: number, first: string): Part[] {
  const n = Math.min(12, Math.max(2, Math.trunc(parts))); const each = Math.floor(cents(owed) / n);
  return Array.from({ length: n }, (_, i) => ({ n: i + 1, dueOn: addMonthsDay(first, i), amount: (i === n - 1 ? cents(owed) - each * (n - 1) : each) / 100 }));
}
/** The same day some months later; the 31st becomes the last day of a shorter month. */
export function addMonthsDay(day: string, months: number) {
  const [y, m, d] = day.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + months, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Checks parts typed in by the school. Returns what is wrong, or null. */
export function checkPlan(parts: Part[], owed: number, issuedOn: string): string | null {
  if (parts.length < 2) return "A payment plan needs at least two parts.";
  if (parts.some((p) => !(p.amount > 0))) return "Each part needs an amount above zero.";
  for (let i = 1; i < parts.length; i++) if (parts[i].dueOn <= parts[i - 1].dueOn) return "Each part must be due after the one before it.";
  if (parts[0].dueOn < issuedOn) return "The first part can't be due before the invoice was made.";
  if (cents(parts.reduce((n, p) => n + p.amount, 0)) !== cents(owed)) return "The parts must add up to what is still owed on the invoice.";
  return null;
}

/** Where each part stands: money paid since the plan was made pays the parts in order. */
export function planState(parts: Part[], paidSince: number, today: string): PartState[] {
  let c = Math.max(0, cents(paidSince));
  return parts.map((p) => {
    const need = cents(p.amount); const got = Math.min(need, c); c -= got;
    const state = got >= need ? "paid" : p.dueOn < today ? "missed" : got > 0 ? "part" : "due";
    return { ...p, paid: got / 100, state };
  });
}
/** What should have been paid by today and wasn't. */
export const behind = (st: PartState[], today: string) => round2(st.filter((p) => p.dueOn < today).reduce((n, p) => n + p.amount - p.paid, 0));

/** How many days before a part is due the family is reminded. */
export const REMIND_BEFORE = 3;
/** The parts to remind a family about today: due within REMIND_BEFORE days, or missed, and not told already. */
export function toRemind(st: (PartState & { toldBefore: string | null; toldLate: string | null })[], today: string, soon: string) {
  return st.flatMap((p) => p.state === "paid" ? [] : p.state === "missed" ? (p.toldLate ? [] : [{ n: p.n, late: true }]) : p.dueOn <= soon && !p.toldBefore ? [{ n: p.n, late: false }] : []);
}
