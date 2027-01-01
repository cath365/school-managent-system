"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { s, getDb, type DB } from "@/db";
import { UserError, action, audit, createSession, endSession, getSession, requireOwner, str } from "@/lib/core";
import { ALL_MODULES, CYCLES, type Cycle } from "@/lib/access";
import { periodFor } from "@/lib/rent";
import { CURRENCIES } from "@/lib/currencies";
import { isDay, isUuid, round2 } from "@/lib/format";
import { removeObjects, storedPathsOf } from "@/lib/storage";
import { notify, notifyRoles } from "@/lib/alerts";
import { TAX_DEFAULTS, checkRules, type Band, type TaxRules } from "@/lib/paye";
import { AI_MODELS } from "@/lib/ai";
import { mainHost, readDomain } from "@/lib/domain";
import { domainProblem } from "@/lib/domain-check";

/* Actions of the platform owner. Each one starts with requireOwner(). */
const done = () => revalidatePath("/platform", "layout");
const num = (raw: string, what: string) => { if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter a number.`); return Number(raw); };
async function getSchool(db: DB, id: string) { const [x] = isUuid(id) ? await db.select().from(s.schools).where(eq(s.schools.id, id)).for("update") : []; if (!x) throw new UserError("This school no longer exists."); return x; }

export const decidePayment = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const id = str(f, "id", 40); const yes = str(f, "decision", 10) === "approve"; const note = str(f, "note", 300) || null;
  if (!yes && !note) throw new UserError("Write why, so the school knows what to fix.");
  const p = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const [p] = isUuid(id) ? await t.select().from(s.rentPayments).where(eq(s.rentPayments.id, id)).for("update") : [];
    if (!p || p.status !== "pending") throw new UserError("This payment was already decided."); const school = await getSchool(t, p.schoolId); const period = yes ? await periodFor(t, school, p.planId, p.cycle as Cycle) : null;
    await t.update(s.rentPayments).set({ status: yes ? "approved" : "rejected", note: [note, period?.note].filter(Boolean).join(". ") || null, decidedAt: new Date(), periodStart: period?.start, periodEnd: period?.end }).where(eq(s.rentPayments.id, id));
    if (period) await t.update(s.schools).set({ planId: p.planId ?? school.planId, paidUntil: period.end }).where(eq(s.schools.id, school.id));
    await audit({ db: t, sid: school.id, user }, yes ? "Confirmed the subscription payment" : "Rejected the subscription payment", `${p.planName}, ${p.currency} ${p.amount}`);
    return p;
  });
  await notifyRoles(db, { schoolId: p.schoolId, kind: yes ? "payYes" : "payNo", title: [`${p.planName}, ${p.currency} ${p.amount}`, note].filter(Boolean).join(": "), from: platform.name }, ["admin"], "/app/subscription");
  done(); return { ok: yes ? "Payment confirmed. The school's time was extended." : "Payment rejected. The school can see your note." };
});
/** For money received outside the system, such as cash. */
export const recordRent = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const planId = str(f, "plan", 40); const cycle = str(f, "cycle", 10) as Cycle; const amount = num(str(f, "amount", 14), "Amount");
  const [plan] = isUuid(planId) ? await db.select().from(s.plans).where(eq(s.plans.id, planId)) : []; if (!plan || !(cycle in CYCLES)) throw new UserError("Choose a plan and a period.");
  await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const school = await getSchool(t, str(f, "school", 40)); const p = await periodFor(t, school, planId, cycle);
    await t.insert(s.rentPayments).values({ schoolId: school.id, planId, planName: plan.name, cycle, amount, currency: platform.currency, method: str(f, "method", 10) || "cash", reference: str(f, "reference", 100) || null, status: "approved", decidedAt: new Date(), periodStart: p.start, periodEnd: p.end, note: p.note });
    await t.update(s.schools).set({ planId, paidUntil: p.end }).where(eq(s.schools.id, school.id)); await audit({ db: t, sid: school.id, user }, "Recorded a subscription payment", `${plan.name}, ${platform.currency} ${amount}${p.note ? `. ${p.note}` : ""}`);
  });
  done(); return { ok: "Payment recorded. The school's time was extended." };
});
export const changeSchool = action(async (f) => {
  const { db, user } = await requireOwner(); const what = str(f, "what", 20); let stored: string[] = [];
  const msg = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const school = await getSchool(t, str(f, "school", 40)); const where = eq(s.schools.id, school.id); const log = (a: string, d?: string) => audit({ db: t, sid: school.id, user }, a, d);
    if (what === "trial") { const days = Math.trunc(num(str(f, "days", 4), "Days")); if (days < 1 || days > 365) throw new UserError("Enter 1 to 365 days."); const from = school.trialEndsAt > new Date() ? school.trialEndsAt : new Date(); const end = new Date(from.getTime() + days * 86_400_000); await t.update(s.schools).set({ trialEndsAt: end }).where(where); await log("Extended the free trial", `${days} days`); return "Free trial extended."; }
    if (what === "pause") { const why = str(f, "reason", 300); if (!why) throw new UserError("Write the reason. The school's administrator will see it."); await t.update(s.schools).set({ suspendedAt: new Date(), suspendReason: why }).where(where); await log("Paused the school", why); return "School paused. Nobody there can use the system until you reopen it."; }
    if (what === "reopen") { await t.update(s.schools).set({ suspendedAt: null, suspendReason: null }).where(where); await log("Reopened the school"); return "School reopened."; }
    if (what === "ai") { const raw = str(f, "aiLimit", 12); const limit = raw ? num(raw, "Monthly AI allowance") : null; if (limit !== null && limit > 10000) throw new UserError("Enter at most 10000 dollars."); await t.update(s.schools).set({ aiLimit: limit }).where(where); await log("Changed the monthly AI allowance", limit === null ? "Same as every school" : `US$${limit}`); return "AI allowance saved."; }
    if (what === "domain") {
      const typed = str(f, "domain", 300); if (!typed) { await t.update(s.schools).set({ domain: null, domainOkAt: null }).where(where); if (school.domain) await log("Removed the website's own address", school.domain); return "Saved. The website opens at its usual address only."; }
      if (!mainHost(process.env.APP_URL)) throw new UserError("First set APP_URL in Vercel to this system's own address.");
      const domain = readDomain(typed, process.env.APP_URL); if (!domain) throw new UserError("Enter the school's own address, such as sunriseschool.com.");
      const [taken] = await t.select({ name: s.schools.name }).from(s.schools).where(and(eq(s.schools.domain, domain), ne(s.schools.id, school.id))); if (taken) throw new UserError(`${taken.name} already uses this address.`);
      if (domain !== school.domain) { await t.update(s.schools).set({ domain, domainOkAt: null }).where(where); await log("Set the website's own address", domain); } return "Address saved. Follow the steps, then press Check.";
    }
    if (what === "notes") { await t.update(s.schools).set({ ownerNotes: str(f, "notes", 5000) || null }).where(where); return "Notes saved."; }
    if (what === "delete") { if (str(f, "confirm", 200) !== school.name) throw new UserError("Type the school's name exactly to delete it."); stored = await storedPathsOf(t, school.id); await t.delete(s.schools).where(where); await audit({ db: t, user }, "Deleted a school", school.name); return "deleted"; }
    throw new UserError("Unknown action.");
  });
  // The school's uploaded files go from storage once its records are gone
  await removeObjects(stored).catch((e) => console.error("Stored files were left behind:", e));
  done(); if (msg === "deleted") redirect("/platform/schools"); return { ok: msg };
});
/** Opens the school's own address as a visitor would, and keeps whether its website answered there. */
export const checkDomain = action(async (f) => {
  const { db, user } = await requireOwner(); const school = await getSchool(db, str(f, "school", 40)); if (!school.domain) throw new UserError("Save the address first.");
  const wrong = await domainProblem(school.domain, school.slug); const where = and(eq(s.schools.id, school.id), eq(s.schools.domain, school.domain));
  if (wrong) { await db.update(s.schools).set({ domainOkAt: null }).where(where); done(); return { error: wrong }; }
  await db.update(s.schools).set({ domainOkAt: new Date() }).where(where); if (!school.domainOkAt) await audit({ db, sid: school.id, user }, "The website's own address works", school.domain);
  done(); return { ok: "It works. The school's website opens at this address." };
});
/** Opens a school as its administrator to help them. It lasts two hours, shows a banner and is written in the school's activity log. */
export const enterSchool = action(async (f) => {
  const { db, user } = await requireOwner(); const id = str(f, "school", 40); if (!isUuid(id)) throw new UserError("This school no longer exists.");
  const [admin] = await db.select().from(s.users).where(and(eq(s.users.schoolId, id), eq(s.users.role, "admin"), eq(s.users.active, true))).orderBy(s.users.createdAt).limit(1); if (!admin) throw new UserError("This school has no active administrator.");
  await audit({ db, sid: id, user }, "Platform support opened the school", str(f, "why", 200) || undefined); await endSession(); await createSession(admin.id, user.id); redirect("/app");
});
export async function endSupport() {
  const session = await getSession(); const owner = session?.supportBy; await endSession(); if (!owner) redirect("/login");
  const [u] = await (await getDb()).select().from(s.users).where(and(eq(s.users.id, owner), eq(s.users.role, "owner"), eq(s.users.active, true))); if (!u) redirect("/login"); await createSession(u.id); redirect("/platform/schools");
}
export const resetSchoolAdmin = action(async (f) => {
  const { db, user } = await requireOwner(); const { issueLogin } = await import("@/lib/core"); const id = str(f, "user", 40); const [u] = isUuid(id) ? await db.select().from(s.users).where(and(eq(s.users.id, id), eq(s.users.role, "admin"))) : []; if (!u?.schoolId) throw new UserError("This login no longer exists.");
  const r = await issueLogin({ db, sid: u.schoolId }, { userId: u.id, login: u.login, name: u.name, role: "admin" }); await audit({ db, sid: u.schoolId, user }, "Reset an administrator's password", u.login); return { secret: { login: r.login, password: r.password } };
});
export const savePlan = action(async (f) => {
  const { db, user } = await requireOwner(); const id = str(f, "id", 40); const name = str(f, "name", 60); if (!name) throw new UserError("Give the plan a name."); const limit = str(f, "studentLimit", 7);
  const v = { name, description: str(f, "description", 300) || null, monthlyPrice: round2(num(str(f, "monthlyPrice", 14), "Monthly price")), termPrice: round2(num(str(f, "termPrice", 14), "Term price")), yearlyPrice: round2(num(str(f, "yearlyPrice", 14), "Yearly price")), studentLimit: limit ? Math.trunc(num(limit, "Student limit")) || null : null, sort: Math.trunc(num(str(f, "sort", 4) || "0", "Order")), active: f.get("active") === "on", modules: f.getAll("module").map(String).filter((m) => (ALL_MODULES as string[]).includes(m)) };
  if (id) await db.update(s.plans).set(v).where(eq(s.plans.id, id)); else await db.insert(s.plans).values(v); await audit({ db, user }, id ? "Changed a plan" : "Added a plan", name); done(); redirect("/platform/plans?saved=1");
});
export const savePlatform = action(async (f) => {
  const { db, user } = await requireOwner(); const name = str(f, "name", 60); const currency = str(f, "currency", 3); const trialDays = Math.trunc(num(str(f, "trialDays", 3), "Trial days")); const graceDays = Math.trunc(num(str(f, "graceDays", 3), "Extra days")); if (!name || !(currency in CURRENCIES)) throw new UserError("Enter a name and choose a currency."); if (trialDays < 1) throw new UserError("The trial must be at least 1 day.");
  await db.update(s.platformSettings).set({ name, currency, trialDays, graceDays, supportEmail: str(f, "supportEmail", 200) || null, supportPhone: str(f, "supportPhone", 60) || null, paymentInstructions: str(f, "paymentInstructions", 3000) || null, signupsOpen: f.get("signupsOpen") === "on" }); await audit({ db, user }, "Changed platform settings"); revalidatePath("/", "layout"); return { ok: "Settings saved." };
});
/** The AI model every school uses and the monthly allowance of a school the owner gave no allowance of its own. */
export const savePlatformAi = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const model = str(f, "model", 60); if (!(model in AI_MODELS)) throw new UserError("Choose a model."); const limit = num(str(f, "limit", 12), "Monthly allowance"); if (limit > 10000) throw new UserError("Enter at most 10000 dollars.");
  await db.update(s.platformSettings).set({ ai: { ...platform.ai, model, limit } }); await audit({ db, user }, "Changed the AI settings", `${AI_MODELS[model as keyof typeof AI_MODELS].label}, US$${limit} a month`); done(); return { ok: "AI settings saved." };
});
export const saveNotice = action(async (f) => {
  const { db } = await requireOwner(); const title = str(f, "title", 120); const body = str(f, "body", 1000); const until = str(f, "until", 10); if (!title || !body) throw new UserError("Write a title and a message."); await db.insert(s.platformNotices).values({ title, body, activeUntil: isDay(until) ? until : null }); done(); return { ok: "Every school administrator will see this." };
});
export const removeNotice = action(async (f) => { const { db } = await requireOwner(); const id = str(f, "id", 40); if (isUuid(id)) await db.delete(s.platformNotices).where(eq(s.platformNotices.id, id)); done(); return null; });
export const answerTicket = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const id = str(f, "id", 40); const body = str(f, "body", 8000); const close = str(f, "close") === "1"; if (!isUuid(id) || (!body && !close)) throw new UserError("Write a message.");
  if (body) await db.insert(s.ticketReplies).values({ ticketId: id, fromPlatform: true, authorName: user.name, body }); await db.update(s.tickets).set({ status: close ? "closed" : "answered", updatedAt: new Date() }).where(eq(s.tickets.id, id));
  if (body) { const [k] = await db.select().from(s.tickets).where(eq(s.tickets.id, id)); if (k) await notify(db, { schoolId: k.schoolId, kind: "support", title: k.subject, from: platform.name }, [{ userId: k.userId, href: `/app/support?open=${id}` }]).catch((e) => console.error("notify", e)); }
  done(); return { ok: close ? "Closed." : "Sent." };
});

/** The owner corrects a year's PAYE bands, NAPSA and NHIMA, or adds a new year when the budget changes them. Schools use them from the next payroll they prepare. */
export const saveTaxRates = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const year = str(f, "year", 4); if (!/^20\d\d$/.test(year)) throw new UserError("Enter the year these rates start, such as 2027.");
  const own = { ...platform.payrollTax };
  if (str(f, "reset", 2) === "1") {
    delete own[year]; await db.update(s.platformSettings).set({ payrollTax: own }).where(eq(s.platformSettings.id, 1));
    await audit({ db, user }, "Reset payroll tax rates", year); done(); redirect(`/platform/payroll-tax?reset=${year}`);
  }
  const pct = (raw: string, what: string) => { if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter a percentage, such as 37 or 39.5.`); return Number(raw); };
  const bands: Band[] = [];
  for (let i = 0; i < 8; i++) {
    const upTo = str(f, `upTo${i}`, 14).replace(/,/g, ""); const p = str(f, `percent${i}`, 6); if (!upTo && !p) continue;
    bands.push([upTo ? round2(num(upTo, `Band ${i + 1}`)) : null, pct(p, `Band ${i + 1}`)]);
  }
  const rules: TaxRules = { bands, napsa: pct(str(f, "napsa", 6), "NAPSA"), ceiling: round2(num(str(f, "ceiling", 14).replace(/,/g, ""), "NAPSA ceiling")), nhima: pct(str(f, "nhima", 6), "NHIMA") };
  const bad = checkRules(rules); if (bad) throw new UserError(bad);
  own[year] = rules; await db.update(s.platformSettings).set({ payrollTax: own }).where(eq(s.platformSettings.id, 1));
  await audit({ db, user }, "Changed payroll tax rates", year); done(); return { ok: `Rates for ${year} saved. Schools use them from the next payroll they prepare.` };
});
