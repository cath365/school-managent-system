import "server-only";
import { notify, type AlertKind } from "./alerts";
import { dueText, tellClass, tellFamily } from "./family";
import { and, asc, count, desc, eq, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, audit, nextNumber, requireSchool, saveFile, teacherClassIds, type Ctx } from "./core";
import { freeTrial } from "./access";
import { REFS, RESOURCES, type Field, type RefName, type Resource } from "./resources";
import { fmtDay, isDay, isUuid, round2 } from "./format";
import { deleteFiles } from "./storage";
import { expenseBeforeDelete, expenseBeforeSave } from "./approvals";
import { recordFormChange } from "./finance-audit";
import { walletNumber } from "./wallet";

/* The shared list, form, save and delete used by every simple record type in resources.ts.
   Tenant safety lives here: every query is tied to ctx.sid, and links to other records are checked too. */

const FAMILY = ["student", "parent"];
export const canRead = (ctx: Ctx, r: Resource) => r.read.includes(ctx.role) || !!r.self?.roles.includes(ctx.role);
export const canWrite = (ctx: Ctx, r: Resource) => r.write.includes(ctx.role);
export const canRemove = (ctx: Ctx, r: Resource) => (r.remove ?? r.write).includes(ctx.role);
export const selfOnly = (ctx: Ctx, r: Resource) => !canWrite(ctx, r) && !r.read.includes(ctx.role) && !!r.self?.roles.includes(ctx.role);

export async function openResource(key: string, need: "read" | "write" | "add" = "read") {
  const res = RESOURCES[key];
  if (!res) return null;
  const roles = need === "read" ? [...res.read, ...(res.self?.roles ?? [])] : [...res.write, ...(res.self?.roles ?? [])];
  const ctx = await requireSchool({ roles, module: res.module });
  return { res, ctx };
}

/** Everything this person may see of a record type. */
export async function scopeWhere(ctx: Ctx, res: Resource): Promise<SQL> {
  const t = res.table; const out: (SQL | undefined)[] = [eq(t.schoolId, ctx.sid)];
  for (const [k, v] of Object.entries(res.fixed ?? {})) out.push(eq(t[k], v));
  const oneOf = (col: any, ids: string[]) => (ids.length ? inArray(col, ids) : sql`false`);
  if (selfOnly(ctx, res)) out.push(ctx.staffId ? eq(t.staffId, ctx.staffId) : sql`false`);
  if (res.scope === "class") {
    if (ctx.role === "teacher") out.push(oneOf(t.classId, (await teacherClassIds(ctx)) ?? []));
    if (FAMILY.includes(ctx.role)) {
      out.push(oneOf(t.classId, ctx.children.flatMap((c) => c.classId ?? [])));
      if (res.key === "online-exams") out.push(eq(t.published, true));
    }
  }
  if (res.scope === "student") {
    if (FAMILY.includes(ctx.role)) out.push(oneOf(t.studentId, ctx.children.map((c) => c.id)));
    if (ctx.role === "teacher") {
      const ids = (await teacherClassIds(ctx)) ?? [];
      out.push(inArray(t.studentId, ctx.db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), oneOf(s.students.classId, ids)))));
    }
  }
  if (res.scope === "audience" && !canWrite(ctx, res)) {
    const dep = ctx.isStaff && ctx.departmentId ? and(eq(t.audience, "department"), eq(t.departmentId, ctx.departmentId)) : undefined;
    out.push(or(inArray(t.audience, ctx.isStaff ? ["everyone", "staff", "public"] : ["everyone", "families", "public"]), dep)!, lte(t.publishOn, ctx.today));
  }
  return and(...out)!;
}

export const visibleFields = (ctx: Ctx, res: Resource) => res.fields.filter((f) => !f.confidential || canWrite(ctx, res));
export const formFields = (ctx: Ctx, res: Resource) => res.fields.filter((f) => !f.readOnly && (canWrite(ctx, res) || !(f.confidential || f.managerOnly)));

/* --------------------------------------------------------------------- lookups */

const labelOf = (row: any, parts: string[]) =>
  row.firstName ? `${row.firstName} ${row.lastName}${row.admissionNo ? ` (${row.admissionNo})` : ""}` : parts.map((p) => row[p]).filter(Boolean).join(", ");

/** `parentId` and `name` are there when the record sits under another one, such as a position in a department. */
export type Option = { id: string; label: string; parentId?: string | null; name?: string };
export async function refOptions(ctx: { db: DB; sid: string }, name: RefName, opts: { q?: string; ids?: string[]; limit?: number } = {}): Promise<Option[]> {
  const ref = REFS[name]; const t = ref.table;
  const conds: (SQL | undefined)[] = [eq(t.schoolId, ctx.sid)];
  if (opts.ids) { const ids = opts.ids.filter(isUuid); if (!ids.length) return []; conds.push(inArray(t.id, ids)); }
  else if (ref.active) conds.push(eq(t.status, "active"));
  if (opts.q) conds.push(ilike(sql`concat_ws(' ', ${sql.join(ref.parts.map((p) => sql`${t[p]}`), sql`, `)})`, like(opts.q)));
  let query = ctx.db.select().from(t as any).where(and(...conds)).orderBy(...ref.order.map((o) => asc(t[o]))).$dynamic();
  if (opts.limit) query = query.limit(opts.limit);
  const rows = (await query) as any[];
  const parents = ref.parent ? new Map((await refOptions(ctx, ref.parent.ref, { ids: [...new Set(rows.map((r) => r[ref.parent!.key]))] })).map((p) => [p.id, p.label])) : null;
  const out = rows.map((r) => ({ id: r.id as string, label: (parents?.has(r[ref.parent!.key]) ? `${parents.get(r[ref.parent!.key])} · ` : "") + labelOf(r, ref.parts), ...(ref.parent && { parentId: r[ref.parent.key] as string | null, name: labelOf(r, ref.parts) }) }));
  if (parents) out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return out;
}
export const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export type Labels = Record<string, string>;
export async function labelsFor(ctx: Ctx, fields: Field[], rows: any[]): Promise<Labels> {
  const want = new Map<RefName, Set<string>>();
  for (const f of fields) if (f.type === "ref") for (const r of rows) if (r[f.name]) (want.get(f.ref!) ?? want.set(f.ref!, new Set()).get(f.ref!)!).add(r[f.name]);
  const out: Labels = {};
  await Promise.all([...want].map(async ([ref, ids]) => { for (const o of await refOptions(ctx, ref, { ids: [...ids] })) out[o.id] = ref === "positions" ? o.name! : o.label; })); // the department is shown beside it
  return out;
}
/** Options for dropdowns. A teacher is offered only their own classes. */
export async function formOptions(ctx: Ctx, fields: Field[], onlyFilters = false) {
  const names = [...new Set(fields.filter((f) => f.type === "ref" && !REFS[f.ref!].big && (!onlyFilters || f.filter)).map((f) => f.ref!))];
  const mine = await teacherClassIds(ctx);
  return Object.fromEntries(await Promise.all(names.map(async (n) => {
    let o = await refOptions(ctx, n);
    if (n === "classes" && mine) o = o.filter((x) => mine.includes(x.id));
    if (n === "classes" && FAMILY.includes(ctx.role)) o = o.filter((x) => ctx.children.some((c) => c.classId === x.id));
    return [n, o] as const;
  }))) as Record<string, Option[]>;
}

/* --------------------------------------------------------------- list and fetch */

export const PAGE = 25;
export async function listRows(ctx: Ctx, res: Resource, params: Record<string, string | undefined>, all = false) {
  const t = res.table; const conds: (SQL | undefined)[] = [await scopeWhere(ctx, res)];
  const q = params.q?.trim().slice(0, 100);
  if (q) {
    const hits: SQL[] = [];
    if (res.search.length) hits.push(ilike(sql`concat_ws(' ', ${sql.join(res.search.map((c) => sql`${t[c]}`), sql`, `)})`, like(q)));
    for (const f of visibleFields(ctx, res)) if (f.type === "ref" && f.list) {
      const ids = (await refOptions({ db: ctx.db, sid: ctx.sid }, f.ref!, { q, limit: 200 })).map((o) => o.id);
      if (ids.length) hits.push(inArray(t[f.name], ids));
    }
    conds.push(hits.length ? or(...hits) : sql`false`);
  }
  for (const f of res.fields) {
    if (!f.filter) continue;
    let v = params[f.name];
    // Day-to-day lists open on active people. "all" shows everyone.
    if (v === undefined && f.name === "status" && (t === s.students || t === s.staff)) v = "active";
    if (!v || v === "all" || (f.type === "ref" && !isUuid(v))) continue;
    conds.push(eq(t[f.name], v));
  }
  const where = and(...conds); const page = Math.max(1, Math.trunc(Number(params.page)) || 1);
  const [{ n }] = await ctx.db.select({ n: count() }).from(t as any).where(where);
  let query = ctx.db.select().from(t as any).where(where).orderBy(...res.order.map((o) => (o.desc ? desc(t[o.by]) : asc(t[o.by]))), asc(t.id)).$dynamic();
  if (!all) query = query.limit(PAGE).offset((page - 1) * PAGE);
  const rows = (await query) as any[];
  return { rows, total: n, page, pages: Math.max(1, Math.ceil(n / PAGE)), labels: await labelsFor(ctx, res.fields, rows) };
}

export async function getRow(ctx: Ctx, res: Resource, id: string) {
  if (!isUuid(id)) return null;
  const [row] = (await ctx.db.select().from(res.table as any).where(and(await scopeWhere(ctx, res), eq(res.table.id, id)))) as any[];
  return row ?? null;
}

/* ----------------------------------------------------------------------- saving */

export async function parseFields(ctx: Ctx, fields: Field[], form: FormData, existing: any | null) {
  const v: Record<string, any> = {}; const drop: string[] = [];
  for (const f of fields) {
    const raw = form.get(f.name); const text = typeof raw === "string" ? raw.trim() : "";
    const label = ctx.t(f.label);
    const bad = (why: string) => new UserError(`${label}: ${why}`);
    if (f.type === "file" || f.type === "image") {
      const id = await saveFile(ctx, raw, { access: f.access ?? "school", image: f.type === "image" });
      if (id) { v[f.name] = id; if (existing?.[f.name]) drop.push(existing[f.name]); }
      else if (form.get(`${f.name}__clear`) && existing?.[f.name]) { v[f.name] = null; drop.push(existing[f.name]); }
      continue;
    }
    if (f.type === "bool") { v[f.name] = raw === "on"; continue; }
    if (!text) {
      if (f.required) throw new UserError(`${label} is required.`);
      v[f.name] = (f.type === "money" || f.type === "int") && typeof f.def === "number" ? f.def : null;
      continue;
    }
    if (f.wallet) { const w = walletNumber(text, ctx.school.country); if ("error" in w) throw bad(w.error); v[f.name] = w.number; continue; }
    switch (f.type) {
      case "int": case "money": {
        if (!(f.type === "int" ? /^-?\d{1,9}$/ : /^-?\d{1,11}(\.\d{1,2})?$/).test(text)) throw bad(f.type === "int" ? "enter a whole number." : "enter an amount such as 1500 or 1500.50.");
        const n = Number(text);
        if (f.min !== undefined && n < f.min) throw bad(`must be ${f.min} or more.`);
        if (f.max !== undefined && n > f.max) throw bad(`must be ${f.max} or less.`);
        v[f.name] = round2(n); break;
      }
      case "date": if (!isDay(text)) throw bad("choose a valid date."); v[f.name] = text; break;
      case "time": if (!/^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/.test(text)) throw bad("enter a time such as 08:30."); v[f.name] = text; break;
      case "select": if (!(text in f.options!)) throw bad("choose one of the options."); v[f.name] = text; break;
      case "email": if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) || text.length > 200) throw bad("enter a full email address."); v[f.name] = text.toLowerCase(); break;
      case "url": if (!/^https?:\/\/\S+$/i.test(text)) throw bad("enter a web address starting with https://"); v[f.name] = text.slice(0, 1000); break;
      case "ref": {
        const [ok] = isUuid(text) ? await ctx.db.select({ id: REFS[f.ref!].table.id }).from(REFS[f.ref!].table as any).where(and(eq(REFS[f.ref!].table.id, text), eq(REFS[f.ref!].table.schoolId, ctx.sid))) : [];
        if (!ok) throw bad("choose one from the list."); v[f.name] = text; break;
      }
      default: v[f.name] = text.slice(0, f.type === "long" ? 20000 : 300);
    }
  }
  return { values: v, drop };
}

export async function saveRecord(ctx: Ctx, res: Resource, id: string | null, form: FormData) {
  const self = selfOnly(ctx, res);
  if (!canWrite(ctx, res) && !self) throw new UserError("You don't have permission to change this.");
  const existing = id ? await getRow(ctx, res, id) : null;
  if (id && !existing) throw new UserError("This record no longer exists.");
  if (self) {
    if (!ctx.staffId) throw new UserError("Your login isn't linked to a staff record. Ask the administrator.");
    if (existing && existing.status !== "pending") throw new UserError("This request has already been answered, so it can't be changed.");
  }
  const { values, drop } = await parseFields(ctx, formFields(ctx, res), form, existing);
  Object.assign(values, res.fixed ?? {});
  if (self) values.staffId = ctx.staffId;
  // Homework, materials and so on remember the teacher who made them
  if (!id && res.table.staffId && !res.fields.some((f) => f.name === "staffId") && ctx.staffId) values.staffId = ctx.staffId;

  const t = res.table;
  const saved = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    await beforeSave(ctx, db, res, values, existing);
    const [row] = (existing
      ? await db.update(t).set(values).where(and(eq(t.id, id!), eq(t.schoolId, ctx.sid))).returning()
      : await db.insert(t).values({ ...values, schoolId: ctx.sid } as any).returning()) as any[];
    const [visible] = await db.select({ id: t.id }).from(t as any).where(and(await scopeWhere({ ...ctx, db }, res), eq(t.id, row.id)));
    if (!visible) throw new UserError("You can only do this for your own classes.");
    await afterSave(ctx, db, res, row, existing);
    await recordFormChange({ ...ctx, db }, db, res.key, res.title(row), existing, row); // money records keep their history
    await audit({ ...ctx, db }, `${existing ? "Changed" : "Added"} ${res.one.toLowerCase()}`, res.title(row));
    return row;
  });
  // Files taken off the record go only once the change is saved
  await deleteFiles(ctx.db, ctx.sid, drop);
  return saved;
}

export async function deleteRecord(ctx: Ctx, res: Resource, id: string) {
  const self = selfOnly(ctx, res);
  if (!canRemove(ctx, res) && !self) throw new UserError("You don't have permission to remove this.");
  const row = await getRow(ctx, res, id);
  if (!row) throw new UserError("This record no longer exists.");
  if (self && row.status !== "pending") throw new UserError("This request has already been answered, so it can't be removed.");
  if (row.userId && row.userId === ctx.user.id) throw new UserError("You can't remove your own record.");
  if (res.key === "loans" && row.repaid > 0) throw new UserError("Repayments were made on this loan. Set its status to Cancelled instead.");
  if (res.table === s.expenses) await expenseBeforeDelete(ctx.db, row);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(res.table).where(and(eq(res.table.id, id), eq(res.table.schoolId, ctx.sid)));
    await recordFormChange({ ...ctx, db: tx as unknown as DB }, tx as unknown as DB, res.key, res.title(row), row, null);
    if (row.userId && res.table !== s.users) await tx.delete(s.users).where(and(eq(s.users.id, row.userId), eq(s.users.schoolId, ctx.sid)));
    await audit({ ...ctx, db: tx as unknown as DB }, `Removed ${res.one.toLowerCase()}`, res.title(row));
  });
  await deleteFiles(ctx.db, ctx.sid, res.fields.filter((f) => f.type === "file" || f.type === "image").flatMap((f) => row[f.name] ?? []));
}

/* -------------------------------------------------------- rules per record type */

const ordered = (from: string | null, to: string | null, what = "The end date") => {
  if (from && to && to < from) throw new UserError(`${what} can't be before the start date.`);
};

/** Stops a school on a paid plan from going past its student limit. A free trial has no limit. */
export async function checkStudentLimit(ctx: Ctx, db: DB, adding: number) {
  const limit = freeTrial(ctx.rent) ? null : ctx.plan?.studentLimit;
  if (!limit || adding <= 0) return;
  await db.execute(sql`select 1 from schools where id = ${ctx.sid} for update`); // one at a time, so two people can't both take the last place
  const [{ n }] = await db.select({ n: count() }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")));
  if (n + adding > limit) throw new UserError(`Your ${ctx.plan!.name} plan covers ${limit} active students and you have ${n}. Choose a larger plan under Subscription to add more.`);
}

/** A position that belongs to one department can't be given to someone in another. */
export async function checkPlace(ctx: { sid: string }, db: DB, departmentId: string, positionId: string) {
  const [pos] = await db.select().from(s.positions).where(and(eq(s.positions.id, positionId), eq(s.positions.schoolId, ctx.sid)));
  if (!pos || (pos.departmentId && pos.departmentId !== departmentId)) throw new UserError("That position belongs to a different department. Choose a position in the person's department.");
}

async function beforeSave(ctx: Ctx, db: DB, res: Resource, v: Record<string, any>, old: any | null) {
  switch (res.table as unknown) {
    case s.years: case s.terms: ordered(v.startsOn, v.endsOn); break;
    case s.exams: case s.events: ordered(v.startsOn, v.endsOn); break;
    case s.quizzes: ordered(v.opensOn, v.closesOn, "The closing date"); break;
    case s.leaves: ordered(v.fromDay, v.toDay); break;
    case s.bursaries: ordered(v.fromDay, v.untilDay); if (v.kind === "percent" && v.value > 100) throw new UserError("A percentage can't be more than 100."); if (!(v.value > 0)) throw new UserError("Enter a percentage or amount above 0."); break;
    case s.students: {
      if (res.key === "alumni") break;
      if (!v.admissionNo) v.admissionNo = old?.admissionNo ?? (await freeNumber(ctx, db, "student", "", s.students, "admissionNo"));
      if (v.sectionId) {
        const [sec] = await db.select().from(s.sections).where(and(eq(s.sections.id, v.sectionId), eq(s.sections.schoolId, ctx.sid)));
        if (sec?.classId !== v.classId) throw new UserError("That section belongs to a different class. Choose a section of the student's class.");
      }
      if (v.status === "active" && old?.status !== "active") await checkStudentLimit(ctx, db, 1);
      break;
    }
    case s.staff: {
      await checkPlace(ctx, db, v.departmentId, v.positionId);
      if (!v.staffNo) v.staffNo = old?.staffNo ?? (await freeNumber(ctx, db, "staff", "S", s.staff, "staffNo", 3));
      if (old?.userId === ctx.user.id && old && ((v.role && v.role !== "admin") || v.status === "left")) throw new UserError("You can't take away your own administrator access. Ask another administrator.");
      break;
    }
    case s.positions: {
      // Moving a position to one department must not leave its workers in another
      if (!old || !v.departmentId) break;
      const [{ n }] = await db.select({ n: count() }).from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.positionId, old.id), sql`${s.staff.departmentId} is distinct from ${v.departmentId}`));
      if (n) throw new UserError("People in other departments have this position. Give them another position first.");
      break;
    }
    case s.parents: {
      // A teacher may change a parent only of their own students, or one nobody is linked to yet
      if (ctx.role !== "teacher" || !old) break;
      const kids = await db.select({ classId: s.students.classId }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.parentId, old.id)));
      const mine = (await teacherClassIds({ ...ctx, db })) ?? []; // inside the transaction: never ctx.db
      if (kids.length && !kids.some((k) => k.classId && mine.includes(k.classId))) throw new UserError("You can only change parents of students in your classes.");
      break;
    }
    case s.notices: if (v.audience === "department") { if (!v.departmentId) throw new UserError("Choose the department this notice is for."); } else v.departmentId = null; break;
    case s.loans: if (v.repaid > v.amount) throw new UserError("Repaid so far can't be more than the loan."); if (v.repaid >= v.amount && v.status === "active") v.status = "settled"; break;
    case s.media: if (!v.url && !v.fileId && !old?.fileId) throw new UserError("Add a file or a link."); break;
    case s.expenses: await expenseBeforeSave({ ...ctx, db }, db, v, old); break;
    case s.budgets: ordered(v.startsOn, v.endsOn); break;
    case s.books: if (old) {
      const [{ n }] = await db.select({ n: count() }).from(s.bookLoans).where(and(eq(s.bookLoans.bookId, old.id), sql`${s.bookLoans.returnedOn} is null`));
      if (v.copies < n) throw new UserError(`${n} copies are out on loan, so you can't own fewer than that.`);
    } break;
    case s.hostelAllocations: case s.transportAllocations: {
      ordered(v.fromDay, v.toDay);
      const t: any = res.table; const key = t === s.hostelAllocations ? "roomId" : "routeId";
      if (v.toDay && v.toDay < ctx.today) break; // a past stay takes no space
      const current = and(eq(t.schoolId, ctx.sid), sql`(${t.toDay} is null or ${t.toDay} >= ${ctx.today})`, old ? ne(t.id, old.id) : undefined);
      const [dup] = await db.select({ id: t.id }).from(t).where(and(current, eq(t.studentId, v.studentId)));
      if (dup) throw new UserError("This student already has a place. End that one first.");
      const [{ n }] = await db.select({ n: count() }).from(t).where(and(current, eq(t[key], v[key])));
      const [room] = key === "roomId"
        ? await db.select({ max: s.hostelRooms.beds }).from(s.hostelRooms).where(eq(s.hostelRooms.id, v.roomId)).for("update")
        : await db.select({ max: s.vehicles.seats }).from(s.routes).innerJoin(s.vehicles, eq(s.vehicles.id, s.routes.vehicleId)).where(eq(s.routes.id, v.routeId));
      if (room && n >= room.max) throw new UserError(key === "roomId" ? `This room is full (${room.max} beds).` : `The vehicle on this route is full (${room.max} seats).`);
      break;
    }
  }
}

/** The next unused number, skipping any that were typed in by hand. */
export async function freeNumber(ctx: { sid: string }, db: DB, name: string, prefix: string, t: any, col: string, width = 4) {
  for (;;) {
    const no = await nextNumber(db, ctx.sid, name, prefix, width);
    const [used] = await db.select({ id: t.id }).from(t).where(and(eq(t.schoolId, ctx.sid), eq(t[col], no)));
    if (!used) return no;
  }
}

async function afterSave(ctx: Ctx, db: DB, res: Resource, row: any, old: any | null) {
  const tell = (kind: AlertKind, title: string, to: (string | null | undefined)[], href: string) => notify(db, { schoolId: ctx.sid, kind, title, from: ctx.user.name, skip: ctx.user.id }, to.map((userId) => ({ userId, href })));
  const nameOf = async (t: typeof s.classes | typeof s.subjects, id: string | null) => (id ? (await db.select({ n: t.name }).from(t).where(and(eq(t.id, id), eq(t.schoolId, ctx.sid))))[0]?.n : null) ?? "";
  const loginOf = async (staffId: string) => (await db.select({ u: s.staff.userId }).from(s.staff).where(and(eq(s.staff.id, staffId), eq(s.staff.schoolId, ctx.sid))))[0]?.u;
  const day = (d: string) => fmtDay(d, ctx.school.lang); const about = (kind: AlertKind, student = false) => ({ schoolId: ctx.sid, kind, from: ctx.user.name, skip: ctx.user.id, student }); const page = `/app/${res.key}/${row.id}`;
  const oneChild = (kind: AlertKind, title: string, student = false) => tellFamily(db, about(kind, student), [{ studentId: row.studentId, title, href: page }]);
  switch (res.table as unknown) {
    case s.materials: case s.liveClasses: if (!old || old.classId !== row.classId) { const subject = await nameOf(s.subjects, row.subjectId); const live = res.table === (s.liveClasses as any); await tellClass(db, about(live ? "live" : "material", true), row.classId, [subject, row.title].filter(Boolean).join(": ") + (live ? `, ${day(row.day)} ${row.startsAt.slice(0, 5)}` : ""), page); } break;
    case s.behaviour: if (!old) await oneChild("behaviour", row.title); break;
    case s.healthVisits: if (!old) await oneChild("health", day(row.day)); break; // what it was about is read after signing in, not in an email
    case s.hostelAllocations: if (!old) { const [r] = await db.select({ r: s.hostelRooms.name, h: s.hostels.name }).from(s.hostelRooms).innerJoin(s.hostels, eq(s.hostels.id, s.hostelRooms.hostelId)).where(and(eq(s.hostelRooms.id, row.roomId), eq(s.hostelRooms.schoolId, ctx.sid))); await oneChild("place", `${r?.h ?? ""}, ${r?.r ?? ""}`, true); } break;
    case s.transportAllocations: if (!old) { const [r] = await db.select({ n: s.routes.name }).from(s.routes).where(and(eq(s.routes.id, row.routeId), eq(s.routes.schoolId, ctx.sid))); await oneChild("place", [r?.n, row.stop].filter(Boolean).join(", "), true); } break;
    case s.exams: if (row.published && !old?.published) { // results are visible from now on
      const got = await db.selectDistinct({ id: s.marks.studentId }).from(s.marks).where(and(eq(s.marks.schoolId, ctx.sid), eq(s.marks.examId, row.id))); await tellFamily(db, about("results", true), got.map((g) => ({ studentId: g.id, title: row.name, href: "/app/report-cards" })));
    } break;
    case s.assignments: case s.quizzes: { // rings the class and its parents: homework when it is given, an exam when it becomes visible
      const exam = res.table === (s.quizzes as any); if (exam && !row.published) break;
      if (old && old.classId === row.classId && (!exam || old.published)) break;
      const subject = await nameOf(s.subjects, row.subjectId);
      await tellClass(db, about(exam ? "exam" : "homework", true), row.classId, `${subject ? `${subject}: ` : ""}${row.title}. ${exam ? `${day(row.opensOn)} – ${day(row.closesOn)}` : dueText(row.dueOn, ctx.school.lang)}`, page); break;
    }
    case s.classSubjects: if (row.staffId && row.staffId !== old?.staffId) await tell("class", [await nameOf(s.classes, row.classId), await nameOf(s.subjects, row.subjectId)].filter(Boolean).join(": "), [await loginOf(row.staffId)], `/app/class-subjects/${row.id}`); break;
    case s.classes: if (row.teacherId && row.teacherId !== old?.teacherId) await tell("class", row.name, [await loginOf(row.teacherId)], `/app/classes/${row.id}`); break;
    case s.leaves: {
      if (old) { if (old.status !== row.status && ["approved", "rejected"].includes(row.status)) await tell(row.status === "approved" ? "leaveYes" : "leaveNo", `${row.fromDay} – ${row.toDay}`, [await loginOf(row.staffId)], `/app/leave/${row.id}`); break; }
      if (row.status !== "pending") break; // a new request rings the administrators and the head of the department
      const [w] = await db.select({ f: s.staff.firstName, l: s.staff.lastName, dep: s.staff.departmentId }).from(s.staff).where(and(eq(s.staff.id, row.staffId), eq(s.staff.schoolId, ctx.sid))); const title = `${w?.f ?? ""} ${w?.l ?? ""}: ${row.fromDay} – ${row.toDay}`;
      const admins = (await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.schoolId, ctx.sid), eq(s.users.role, "admin"), eq(s.users.active, true)))).map((u) => u.id);
      const [head] = w?.dep ? await db.select({ u: s.staff.userId, id: s.staff.id }).from(s.departments).innerJoin(s.staff, eq(s.staff.id, s.departments.headId)).where(and(eq(s.departments.id, w.dep), eq(s.departments.schoolId, ctx.sid))) : [];
      await tell("leave", title, admins, `/app/leave/${row.id}`);
      if (head?.u && head.id !== row.staffId && !admins.includes(head.u)) await tell("leave", title, [head.u], `/app/team/${w!.dep}`);
      break;
    }
    case s.years: case s.terms: {
      if (!row.isCurrent) break; // one current session and one current term
      const t = res.table;
      await db.update(t).set({ isCurrent: false } as any).where(and(eq(t.schoolId, ctx.sid), ne(t.id, row.id)));
      if (t === (s.terms as any)) {
        await db.update(s.years).set({ isCurrent: false }).where(and(eq(s.years.schoolId, ctx.sid), ne(s.years.id, row.yearId)));
        await db.update(s.years).set({ isCurrent: true }).where(and(eq(s.years.schoolId, ctx.sid), eq(s.years.id, row.yearId)));
      }
      break;
    }
    case s.staff: case s.students: case s.parents: {
      if (res.table === (s.parents as any) && old && old.email !== row.email && row.emailOff) await db.update(s.parents).set({ emailOff: false }).where(eq(s.parents.id, row.id)); // a new address starts with emails on
      if (!row.userId || !old) break; // keep the login in step with the record
      const set: Record<string, any> = { name: row.name ?? `${row.firstName} ${row.lastName}` };
      if (row.status) set.active = row.status === "active";
      if (res.table === (s.staff as any)) set.role = row.role;
      await db.update(s.users).set(set).where(and(eq(s.users.id, row.userId), eq(s.users.schoolId, ctx.sid)));
      if (set.active === false || (set.role && set.role !== old.role)) await db.delete(s.userSessions).where(eq(s.userSessions.userId, row.userId));
      break;
    }
  }
}
