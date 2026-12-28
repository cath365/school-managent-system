"use server";
/* Importing students, parents and staff from a CSV or Excel file. If any row has a problem nothing is saved, and the school is told which rows to fix. */
import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, requireSchool, teacherClassIds, type Ctx } from "@/lib/core";
import { checkStudentLimit, freeNumber } from "@/lib/engine";
import { isDay, round2 } from "@/lib/format";
import { listOf, looksLikeEmail, nameKey, notImported, phoneKey, readList, tidy } from "@/lib/imports";
import { guard } from "@/lib/nav";
import { walletNumber } from "@/lib/wallet";

/** A message put together from sentences, each translated, with {1}, {2} filled in. */
const say = (ctx: Ctx, parts: [string, ...(string | number)[]][]) => parts.map(([text, ...xs]) => xs.reduce<string>((m, x, i) => m.replace(`{${i + 1}}`, String(x)), ctx.t(text))).join(" ");
const genderOf = (g: string) => (/^(f|female)$/i.test(g) ? "female" : /^(m|male)$/i.test(g) ? "male" : null);
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/* -------------------------------------------------------------------- students */

const STUDENT_COLS = { first: ["first_name", "firstname", "first"], last: ["last_name", "lastname", "surname", "last"], no: ["admission_no", "admission_number", "admission"], gender: ["gender", "sex"], birth: ["birth_date", "date_of_birth", "dob"], cls: ["class"], section: ["section"], phone: ["phone"], address: ["address"], pname: ["parent_name", "parent"], pphone: ["parent_phone"], pemail: ["parent_email"] };
export const importStudents = action(async (f) => {
  const ctx = await requireSchool(guard("student-import"));
  const { rows, has, cell } = await readList(f, STUDENT_COLS, { days: ["birth"], phones: ["phone", "pphone"] });
  if (!has("first") || !has("last") || !has("cls")) throw new UserError("The first row must have the columns first_name, last_name and class. Download the template to see an example."); if (!rows.length) throw new UserError("The file has no students in it."); if (rows.length > 2000) throw new UserError("Import up to 2,000 students at a time.");
  // Only those who may add classes (the admin) can have the import create the missing ones
  const add = f.get("addClasses") === "on" && ctx.role === "admin";
  const mine = await teacherClassIds(ctx); const [classes, sections] = await Promise.all([ctx.db.select().from(s.classes).where(and(eq(s.classes.schoolId, ctx.sid), mine ? (mine.length ? inArray(s.classes.id, mine) : sql`false`) : undefined)), ctx.db.select().from(s.sections).where(eq(s.sections.schoolId, ctx.sid))]);
  const newClasses = new Map<string, string>(); const newSections = new Map<string, { cls: string; name: string }>(); let noClass = false;
  const problems: string[] = []; const ready = rows.map((r, i) => {
    const v = (k: string) => cell(r, k); const line = i + 2; const cname = tidy(v("cls")); const sname = tidy(v("section"));
    const cls = classes.find((c) => nameKey(c.name) === nameKey(cname)); const section = sname && cls ? sections.find((x) => x.classId === cls.id && nameKey(x.name) === nameKey(sname)) : undefined;
    if (!v("first") || !v("last")) problems.push(`Row ${line}: first and last name are needed.`);
    else if (!cname) problems.push(`Row ${line}: the class is empty.`);
    else if (!cls && !add) { problems.push(`Row ${line}: there is no class called “${cname}”.`); noClass = true; }
    else if (!cls && cname.length > 60) problems.push(`Row ${line}: the class name is too long.`);
    else if (sname && !section && !add) problems.push(`Row ${line}: ${cls!.name} has no section called “${sname}”.`);
    else if (sname && !section && sname.length > 30) problems.push(`Row ${line}: the section name is too long.`);
    else if (v("birth") && !isDay(v("birth"))) problems.push(`Row ${line}: write the date of birth as 2015-04-30.`);
    else {
      if (!cls && !newClasses.has(nameKey(cname))) newClasses.set(nameKey(cname), cname);
      if (sname && !section && !newSections.has(`${nameKey(cname)}|${nameKey(sname)}`)) newSections.set(`${nameKey(cname)}|${nameKey(sname)}`, { cls: nameKey(cname), name: sname });
    }
    return { cls: nameKey(cname), section: sname ? `${nameKey(cname)}|${nameKey(sname)}` : "", classId: cls?.id, sectionId: section?.id ?? null, firstName: v("first"), lastName: v("last"), no: v("no"), gender: genderOf(v("gender")), birthDate: v("birth") || null, phone: v("phone") || null, address: v("address") || null, pname: v("pname"), pphone: v("pphone"), pemail: v("pemail").toLowerCase() };
  });
  if (newClasses.size > 50) problems.push(`The file would add ${newClasses.size} new classes. Check the class names, or add up to 50 at a time.`);
  const given = ready.map((r) => r.no).filter(Boolean); const twice = given.find((n, i) => given.indexOf(n) !== i); if (twice) problems.push(`Admission number ${twice} is in the file twice.`);
  if (given.length) for (const t of await ctx.db.select({ no: s.students.admissionNo }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), inArray(s.students.admissionNo, given)))) problems.push(`Admission number ${t.no} is already used.`);
  if (problems.length) {
    const known = classes.map((c) => c.name).sort(byName);
    throw notImported(problems, !noClass ? "" : ` ${known.length ? `The classes in the system are: ${known.slice(0, 15).join(", ")}${known.length > 15 ? " and more" : ""}.` : mine ? "You have no classes yet." : "The school has no classes yet."}${ctx.role === "admin" ? " Tick “Add the classes and sections that are missing” to add them as you import." : ""}`);
  }
  const className = (k: string) => newClasses.get(k) ?? classes.find((c) => nameKey(c.name) === k)?.name;
  const sectionNames = [...newSections.values()].map((x) => `${className(x.cls)} ${x.name}`);
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await checkStudentLimit({ ...ctx, db }, db, ready.length); const parents = new Map((await db.select().from(s.parents).where(eq(s.parents.schoolId, ctx.sid))).filter((p) => p.phone).map((p) => [phoneKey(p.phone), p.id]));
    const classIds = new Map(classes.map((c) => [nameKey(c.name), c.id])); const sectionIds = new Map<string, string>();
    // A number in the name ("Grade 3") gives the class its order, so promotion knows which class comes next
    if (newClasses.size) for (const c of await db.insert(s.classes).values([...newClasses.values()].map((name) => ({ schoolId: ctx.sid, name, level: Math.min(99, Number(/\d+/.exec(name)?.[0] ?? 1)) }))).returning()) classIds.set(nameKey(c.name), c.id);
    for (const [k, x] of newSections) { const [row] = await db.insert(s.sections).values({ schoolId: ctx.sid, classId: classIds.get(x.cls)!, name: x.name }).returning(); sectionIds.set(k, row.id); }
    for (const { no, pname, pphone, pemail, cls, section, ...r } of ready) {
      let parentId: string | null = null; const phone = phoneKey(pphone);
      if (pname) { parentId = (phone && parents.get(phone)) || null; if (!parentId) { const [p] = await db.insert(s.parents).values({ schoolId: ctx.sid, name: pname, phone: pphone || null, email: pemail || null }).returning(); parentId = p.id; if (phone) parents.set(phone, p.id); } }
      await db.insert(s.students).values({ ...r, classId: r.classId ?? classIds.get(cls)!, sectionId: r.sectionId ?? (section ? sectionIds.get(section) ?? null : null), schoolId: ctx.sid, parentId, admissionNo: no || (await freeNumber(ctx, db, "student", "", s.students, "admissionNo")), admittedOn: ctx.today });
    }
    if (newClasses.size || newSections.size) await audit({ ...ctx, db }, "Added classes from an import", [...newClasses.values(), ...sectionNames].join(", "));
    await audit({ ...ctx, db }, "Imported students", String(ready.length));
  });
  revalidatePath("/app", "layout");
  return { ok: say(ctx, [["{1} students imported.", ready.length], ...(newClasses.size ? [["New classes: {1}.", listOf([...newClasses.values()])] as [string, string]] : []), ...(sectionNames.length ? [["New sections: {1}.", listOf(sectionNames)] as [string, string]] : [])]) };
});

/* --------------------------------------------------------------------- parents */

const PARENT_COLS = { name: ["name", "full_name", "parent_name", "parent"], relation: ["relation", "relationship"], phone: ["phone", "parent_phone", "phone_number"], email: ["email", "parent_email"], occupation: ["occupation", "job"], address: ["address"], children: ["children", "child", "students", "admission_no", "admission_numbers", "student_admission_no"] };
const RELATIONS: Record<string, string> = { mother: "mother", mum: "mother", mom: "mother", father: "father", dad: "father", parent: "parent", guardian: "guardian", sponsor: "sponsor" };
export const importParents = action(async (f) => {
  const ctx = await requireSchool(guard("parent-import"));
  const { rows, has, cell } = await readList(f, PARENT_COLS, { phones: ["phone"] });
  if (!has("name")) throw new UserError("The first row must have the column name. Download the template to see an example."); if (!rows.length) throw new UserError("The file has no parents in it."); if (rows.length > 2000) throw new UserError("Import up to 2,000 parents at a time.");
  const [parents, students] = await Promise.all([ctx.db.select({ id: s.parents.id, phone: s.parents.phone, email: s.parents.email }).from(s.parents).where(eq(s.parents.schoolId, ctx.sid)), ctx.db.select({ id: s.students.id, no: s.students.admissionNo, first: s.students.firstName, last: s.students.lastName, parentId: s.students.parentId }).from(s.students).where(eq(s.students.schoolId, ctx.sid))]);
  const byPhone = new Map(parents.filter((p) => phoneKey(p.phone).length >= 9).map((p) => [phoneKey(p.phone), p.id])); const byEmail = new Map(parents.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p.id]));
  const kids = new Map(students.map((x) => [x.no.toLowerCase(), x]));
  type Entry = { id?: string; values: typeof s.parents.$inferInsert; children: string[] };
  const entries: Entry[] = []; const inFile = new Map<string, Entry>(); const claimed = new Map<string, number>(); const problems: string[] = [];
  rows.forEach((r, i) => {
    const v = (k: string) => cell(r, k); const line = i + 2; const name = tidy(v("name")); const email = v("email").toLowerCase(); const phone = phoneKey(v("phone")); const relation = RELATIONS[nameKey(v("relation") || "parent")];
    const nos = v("children").split(/[\s,;/]+/).filter(Boolean); const found = nos.map((n) => kids.get(n.toLowerCase()));
    if (!name) { problems.push(`Row ${line}: the name is empty.`); return; }
    if (!relation) { problems.push(`Row ${line}: the relation must be mother, father, parent, guardian or sponsor.`); return; }
    if (email && !looksLikeEmail(email)) { problems.push(`Row ${line}: “${email}” is not a full email address.`); return; }
    const missing = nos.filter((_, j) => !found[j]); if (missing.length) { problems.push(`Row ${line}: no student has the admission number ${missing.join(", ")}.`); return; }
    // The same person twice in the file, or someone already in the system, is kept once
    const key = (phone.length >= 9 && `p:${phone}`) || (email && `e:${email}`) || ""; let entry = key ? inFile.get(key) : undefined;
    if (!entry) { entry = { id: (phone.length >= 9 && byPhone.get(phone)) || (email && byEmail.get(email)) || undefined, values: { schoolId: ctx.sid, name, relation, phone: v("phone") || null, email: email || null, occupation: v("occupation") || null, address: v("address") || null }, children: [] }; entries.push(entry); if (key) inFile.set(key, entry); }
    for (const k of found) {
      if (k!.parentId && k!.parentId !== entry.id) { problems.push(`Row ${line}: ${k!.first} ${k!.last} (${k!.no}) already has a parent. Change it on the student's page.`); continue; }
      const other = claimed.get(k!.id); if (other !== undefined && entries[other] !== entry) { problems.push(`Row ${line}: ${k!.first} ${k!.last} (${k!.no}) is also given to another parent in the file.`); continue; }
      claimed.set(k!.id, entries.indexOf(entry)); if (!entry.children.includes(k!.id)) entry.children.push(k!.id);
    }
  });
  if (problems.length) throw notImported(problems);
  const fresh = entries.filter((e) => !e.id); const known = entries.length - fresh.length; let linked = 0;
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    if (fresh.length) (await db.insert(s.parents).values(fresh.map((e) => e.values)).returning({ id: s.parents.id })).forEach((p, i) => { fresh[i].id = p.id; });
    for (const e of entries) { const change = e.children.filter((id) => students.find((x) => x.id === id)!.parentId !== e.id); if (change.length) { await db.update(s.students).set({ parentId: e.id! }).where(and(eq(s.students.schoolId, ctx.sid), inArray(s.students.id, change))); linked += change.length; } }
    await audit({ ...ctx, db }, "Imported parents", `${fresh.length} new, ${linked} students linked`);
  });
  revalidatePath("/app", "layout");
  return { ok: say(ctx, [["{1} parents imported.", fresh.length], ...(known ? [["{1} were already in the system.", known] as [string, number]] : []), ...(linked ? [["{1} students linked to their parent.", linked] as [string, number]] : [])]) };
});

/* ----------------------------------------------------------------------- staff */

const STAFF_COLS = { first: ["first_name", "firstname", "first"], last: ["last_name", "lastname", "surname", "last"], role: ["role"], department: ["department", "dept"], position: ["position", "job_title", "title"], no: ["staff_no", "staff_number", "employee_no"], gender: ["gender", "sex"], birth: ["birth_date", "date_of_birth", "dob"], phone: ["phone", "phone_number"], email: ["email"], address: ["address"], qualification: ["qualification"], joined: ["joined_on", "date_joined", "start_date"], salary: ["basic_salary", "salary"], allowances: ["allowances"], deductions: ["deductions"], bank: ["bank_name", "bank"], account: ["bank_account", "account_number", "account_no"], momo: ["momo_number", "mobile_money_number", "mobile_money"], nrc: ["nrc", "nrc_number"], tpin: ["tpin"], napsa: ["napsa_no", "napsa_number", "napsa"], nhima: ["nhima_no", "nhima_number", "nhima"] };
const ROLES: Record<string, string> = { teacher: "teacher", accountant: "accountant", librarian: "librarian", receptionist: "receptionist", "hostel manager": "hostel_manager", driver: "driver", support: "support", "support staff": "support" };
export const importStaff = action(async (f) => {
  const ctx = await requireSchool(guard("staff-import"));
  const { rows, has, cell } = await readList(f, STAFF_COLS, { days: ["birth", "joined"], phones: ["phone", "momo"] });
  if (!has("first") || !has("last") || !has("department") || !has("position")) throw new UserError("The first row must have the columns first_name, last_name, department and position. Download the template to see an example."); if (!rows.length) throw new UserError("The file has no staff in it."); if (rows.length > 500) throw new UserError("Import up to 500 staff at a time.");
  const add = f.get("addPlaces") === "on";
  const [staff, departments, positions] = await Promise.all([ctx.db.select({ no: s.staff.staffNo, phone: s.staff.phone, email: s.staff.email }).from(s.staff).where(eq(s.staff.schoolId, ctx.sid)), ctx.db.select().from(s.departments).where(eq(s.departments.schoolId, ctx.sid)), ctx.db.select().from(s.positions).where(eq(s.positions.schoolId, ctx.sid))]);
  const phones = new Set(staff.map((x) => phoneKey(x.phone)).filter((p) => p.length >= 9)); const emails = new Set(staff.flatMap((x) => (x.email ? [x.email.toLowerCase()] : []))); const numbers = new Set(staff.map((x) => x.no.toLowerCase()));
  const newDepartments = new Map<string, string>(); const newPositions = new Map<string, { dep: string; name: string }>(); const seen = new Map<string, number>(); const nosInFile = new Map<string, number>(); let noPlace = false; let skipped = 0;
  const problems: string[] = []; const ready: { dep: string; pos: string; departmentId?: string; positionId?: string; values: Omit<typeof s.staff.$inferInsert, "departmentId" | "positionId"> }[] = [];
  rows.forEach((r, i) => {
    const v = (k: string) => cell(r, k); const line = i + 2; const bad = (why: string) => problems.push(`Row ${line}: ${why}`);
    const dname = tidy(v("department")); const pname = tidy(v("position")); const roleText = nameKey(v("role").replace(/_/g, " ")); const role = roleText ? ROLES[roleText] : "teacher";
    const dep = departments.find((d) => nameKey(d.name) === nameKey(dname)); const named = positions.filter((p) => nameKey(p.name) === nameKey(pname)); const pos = (dep && named.find((p) => p.departmentId === dep.id)) || named.find((p) => !p.departmentId);
    const email = v("email").toLowerCase(); const phone = phoneKey(v("phone")); const no = v("no");
    const money = (k: string, label: string) => { const x = v(k).replace(/[\s,]/g, ""); if (!x) return 0; if (!/^\d+(\.\d+)?$/.test(x)) { bad(`${label} must be a number, such as 4500.`); return null; } return round2(+x); };
    if (!v("first") || !v("last")) return bad("first and last name are needed.");
    if (["admin", "administrator"].includes(roleText)) return bad("add administrators one at a time on the Staff page.");
    if (!role) return bad("the role must be teacher, accountant, librarian, receptionist, hostel manager, driver or support staff.");
    if (!dname || !pname) return bad("the department and position are needed.");
    if (!dep && !add) { noPlace = true; return bad(`there is no department called “${dname}”.`); }
    if (!pos && !add) { noPlace = true; return bad(`there is no position called “${pname}” in ${dep!.name}.`); }
    if (dname.length > 80 || pname.length > 80) return bad("the department or position name is too long.");
    if (email && !looksLikeEmail(email)) return bad(`“${email}” is not a full email address.`);
    if (v("birth") && !isDay(v("birth"))) return bad("write the date of birth as 1990-04-30.");
    if (v("joined") && !isDay(v("joined"))) return bad("write the day they joined as 2024-01-08.");
    if (no && numbers.has(no.toLowerCase())) return bad(`staff number ${no} is already used.`); if (no && nosInFile.has(no.toLowerCase())) return bad(`staff number ${no} is also on row ${nosInFile.get(no.toLowerCase())}.`); if (no) nosInFile.set(no.toLowerCase(), line);
    const who = (phone.length >= 9 && `p:${phone}`) || (email && `e:${email}`) || ""; if (who && seen.has(who)) return bad(`this is the same person as row ${seen.get(who)}.`); if (who) seen.set(who, line);
    let momoNumber: string | null = null; if (v("momo")) { const w = walletNumber(v("momo"), ctx.school.country); if ("error" in w) return bad(`mobile money number: ${w.error}`); momoNumber = w.number; }
    const basicSalary = money("salary", "the basic salary"), allowances = money("allowances", "allowances"), deductions = money("deductions", "deductions"); if (basicSalary === null || allowances === null || deductions === null) return;
    // Someone already on the staff list is left as they are, so a file can be imported again after fixing it
    if ((phone.length >= 9 && phones.has(phone)) || (email && emails.has(email))) { skipped++; return; }
    if (!dep) newDepartments.set(nameKey(dname), newDepartments.get(nameKey(dname)) ?? dname);
    if (!pos && !newPositions.has(`${nameKey(dname)}|${nameKey(pname)}`)) newPositions.set(`${nameKey(dname)}|${nameKey(pname)}`, { dep: nameKey(dname), name: pname });
    ready.push({ dep: nameKey(dname), pos: `${nameKey(dname)}|${nameKey(pname)}`, departmentId: dep?.id, positionId: pos?.id, values: { schoolId: ctx.sid, staffNo: no, firstName: v("first"), lastName: v("last"), role, gender: genderOf(v("gender")), birthDate: v("birth") || null, phone: v("phone") || null, email: email || null, address: v("address") || null, qualification: v("qualification") || null, joinedOn: v("joined") || ctx.today, basicSalary, allowances, deductions, bankName: v("bank") || null, bankAccount: v("account") || null, momoNumber, nrc: v("nrc") || null, tpin: v("tpin") || null, napsaNo: v("napsa") || null, nhimaNo: v("nhima") || null } });
  });
  if (newDepartments.size + newPositions.size > 60) problems.push("The file would add more than 60 departments and positions. Check their names.");
  if (problems.length) {
    const known = departments.map((d) => d.name).sort(byName);
    throw notImported(problems, !noPlace ? "" : ` ${known.length ? `The departments in the system are: ${known.slice(0, 15).join(", ")}.` : "The school has no departments yet."} Tick “Add the departments and positions that are missing” to add them as you import.`);
  }
  if (!ready.length) throw new UserError("Nothing was imported. Everyone in the file is already on the staff list.");
  const depName = (k: string) => newDepartments.get(k) ?? departments.find((d) => nameKey(d.name) === k)?.name;
  const positionNames = [...newPositions.values()].map((x) => `${x.name} (${depName(x.dep)})`);
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; const depIds = new Map(departments.map((d) => [nameKey(d.name), d.id])); const posIds = new Map<string, string>();
    if (newDepartments.size) for (const d of await db.insert(s.departments).values([...newDepartments.values()].map((name) => ({ schoolId: ctx.sid, name }))).returning()) depIds.set(nameKey(d.name), d.id);
    for (const [k, x] of newPositions) { const [p] = await db.insert(s.positions).values({ schoolId: ctx.sid, name: x.name, departmentId: depIds.get(x.dep)! }).returning(); posIds.set(k, p.id); }
    for (const r of ready) await db.insert(s.staff).values({ ...r.values, departmentId: r.departmentId ?? depIds.get(r.dep)!, positionId: r.positionId ?? posIds.get(r.pos)!, staffNo: r.values.staffNo || (await freeNumber(ctx, db, "staff", "S", s.staff, "staffNo", 3)) });
    if (newDepartments.size || newPositions.size) await audit({ ...ctx, db }, "Added departments and positions from an import", [...newDepartments.values(), ...positionNames].join(", "));
    await audit({ ...ctx, db }, "Imported staff", String(ready.length));
  });
  revalidatePath("/app", "layout");
  return { ok: say(ctx, [["{1} staff imported.", ready.length], ...(skipped ? [["{1} were already on the staff list and were left as they were.", skipped] as [string, number]] : []), ...(newDepartments.size ? [["New departments: {1}.", listOf([...newDepartments.values()])] as [string, string]] : []), ...(positionNames.length ? [["New positions: {1}.", listOf(positionNames)] as [string, string]] : []), ["Give each one a login from their page when they need one."]]) };
});
