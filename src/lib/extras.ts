/* Boarding and bus fares: what a student who lives in the hostel or rides the school bus pays for a term, from the
   cost of the room (Hostel rooms) and the fare of the route (Transport routes). Billed with the class's fees, or on
   their own for students who started boarding or riding later. A student is billed once a term for each. */
import { and, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { s, type DB } from "@/db";
import { translator } from "./i18n";

export type Extra = { label: string; amount: number; category: "boarding" | "transport" };
export type Place = { studentId: string; from: string; name: string; amount: number | null };
type Term = { id: string; startsOn: string; endsOn: string };

/** For each student, the lines still to bill: the latest hostel place and the latest bus place of the term, when it costs
    something and the student has no line of that kind on an invoice of the term yet. */
export function pickExtras(beds: Place[], seats: Place[], billed: { studentId: string; category: string }[], words: { boarding: string; transport: string }) {
  const had = new Set(billed.map((b) => `${b.studentId}|${b.category}`)); const out = new Map<string, Extra[]>();
  const add = (list: Place[], category: Extra["category"]) => {
    const latest = new Map<string, Place>(); for (const p of list) { const was = latest.get(p.studentId); if (!was || p.from > was.from) latest.set(p.studentId, p); }
    for (const p of latest.values()) {
      if (!p.amount || p.amount <= 0 || had.has(`${p.studentId}|${category}`)) continue;
      out.set(p.studentId, [...(out.get(p.studentId) ?? []), { label: `${words[category]}: ${p.name}`, amount: p.amount, category }]);
    }
  };
  add(beds, "boarding"); add(seats, "transport"); return out;
}

/** What the active students who board or ride during the term still owe for it. only: just these students. */
export async function termExtras(db: DB, school: { id: string; lang: string }, term: Term, only?: string[]) {
  const t = translator(school.lang); const sid = school.id;
  const during = (from: AnyPgColumn, to: AnyPgColumn) => and(lte(from, term.endsOn), or(isNull(to), gte(to, term.startsOn)));
  const who = (col: AnyPgColumn) => (only ? (only.length ? inArray(col, only) : sql`false`) : undefined);
  const H = s.hostelAllocations, T = s.transportAllocations;
  const [beds, seats, billed] = await Promise.all([
    db.select({ studentId: H.studentId, from: H.fromDay, hostel: s.hostels.name, room: s.hostelRooms.name, amount: s.hostelRooms.cost }).from(H)
      .innerJoin(s.hostelRooms, eq(s.hostelRooms.id, H.roomId)).innerJoin(s.hostels, eq(s.hostels.id, s.hostelRooms.hostelId)).innerJoin(s.students, eq(s.students.id, H.studentId))
      .where(and(eq(H.schoolId, sid), eq(s.students.status, "active"), during(H.fromDay, H.toDay), who(H.studentId))),
    db.select({ studentId: T.studentId, from: T.fromDay, name: s.routes.name, amount: s.routes.fare }).from(T)
      .innerJoin(s.routes, eq(s.routes.id, T.routeId)).innerJoin(s.students, eq(s.students.id, T.studentId))
      .where(and(eq(T.schoolId, sid), eq(s.students.status, "active"), during(T.fromDay, T.toDay), who(T.studentId))),
    db.selectDistinct({ studentId: s.invoices.studentId, category: s.invoiceItems.category }).from(s.invoiceItems).innerJoin(s.invoices, eq(s.invoices.id, s.invoiceItems.invoiceId))
      .where(and(eq(s.invoices.schoolId, sid), eq(s.invoices.termId, term.id), eq(s.invoices.cancelled, false), inArray(s.invoiceItems.category, ["boarding", "transport"]), who(s.invoices.studentId))),
  ]);
  return pickExtras(beds.map((b) => ({ studentId: b.studentId, from: b.from, name: `${b.hostel}, ${b.room}`, amount: b.amount })), seats, billed, { boarding: t("Boarding"), transport: t("Bus fare") });
}
/** How many lines of each kind are still to bill, for the page. */
export const countExtras = (m: Map<string, Extra[]>) => { let boarding = 0, transport = 0; for (const l of m.values()) for (const x of l) x.category === "boarding" ? boarding++ : transport++; return { boarding, transport, students: m.size }; };
