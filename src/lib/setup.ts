import { eq, sql } from "drizzle-orm";
import { s, type DB } from "@/db";

export const slugify = (v: string) => v.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "school";

/** Creates a school with its free trial, first administrator and sensible starting lists. */
export async function createSchool(db: DB, v: { name: string; email: string; phone?: string; country?: string; city?: string; currency: string; timezone: string; lang?: string; adminName: string; passwordHash: string; trialDays: number; today: string }) {
  return db.transaction(async (tx) => {
    const root = slugify(v.name); let slug = root;
    for (let i = 2; (await tx.select({ id: s.schools.id }).from(s.schools).where(eq(s.schools.slug, slug))).length; i++) slug = `${root}-${i}`;
    const [school] = await tx.insert(s.schools).values({
      name: v.name, slug, email: v.email, phone: v.phone || null, country: v.country || null, city: v.city || null, currency: v.currency, timezone: v.timezone, lang: v.lang ?? "en",
      trialEndsAt: new Date(Date.now() + v.trialDays * 86_400_000),
    }).returning();
    const [user] = await tx.insert(s.users).values({ schoolId: school.id, login: v.email, name: v.adminName, role: "admin", passwordHash: v.passwordHash }).returning();
    const place = await addDepartments(tx as unknown as DB, school.id);
    const [first, ...rest] = v.adminName.trim().split(/\s+/);
    await tx.insert(s.staff).values({ schoolId: school.id, userId: user.id, staffNo: "ADM", firstName: first, lastName: rest.join(" ") || "-", role: "admin", email: v.email, phone: v.phone || null, joinedOn: v.today, ...place("Administration", "School owner") });

    const y = Number(v.today.slice(0, 4));
    const [year] = await tx.insert(s.years).values({ schoolId: school.id, name: String(y), startsOn: `${y}-01-01`, endsOn: `${y}-12-31`, isCurrent: true }).returning();
    const m = Number(v.today.slice(5, 7)); const now = m <= 4 ? 0 : m <= 8 ? 1 : 2;
    await tx.insert(s.terms).values([["Term 1", "01-01", "04-30"], ["Term 2", "05-01", "08-31"], ["Term 3", "09-01", "12-31"]].map(([name, a, b], i) => ({ schoolId: school.id, yearId: year.id, name, startsOn: `${y}-${a}`, endsOn: `${y}-${b}`, isCurrent: i === now })));
    const names = (list: string[]) => list.map((name) => ({ schoolId: school.id, name }));
    await tx.insert(s.gradeScales).values(([["A", 80, 5, "Excellent"], ["B", 70, 4, "Very good"], ["C", 60, 3, "Good"], ["D", 50, 2, "Fair"], ["E", 40, 1, "Weak"], ["F", 0, 0, "Fail"]] as const).map(([name, minPercent, points, remark]) => ({ schoolId: school.id, name, minPercent, points, remark })));
    await tx.insert(s.feeTypes).values(names(["Tuition", "Registration", "Exam fee", "Uniform", "Meals", "Transport", "Hostel"]));
    await tx.insert(s.expenseCategories).values(names(["Salaries", "Utilities", "Repairs", "Supplies", "Food", "Transport"]));
    await tx.insert(s.enquiryCategories).values(names(["Admission", "Fees", "General"]));
    await tx.insert(s.certificates).values([
      { schoolId: school.id, name: "Certificate of completion", heading: "Certificate of Completion", body: "This is to certify that\n{name}\nadmission number {admission_no}, has completed the programme of study in {class}\nat {school} in the {session} academic session.\n\nGiven on {date}", signatory: "Head of school" },
      { schoolId: school.id, name: "Character certificate", heading: "Character Certificate", body: "This is to certify that {name}, admission number {admission_no}, was a student of {class} at {school}.\nDuring this time the student was of good character and conduct.\n\nGiven on {date}", signatory: "Head of school" },
    ]);
    await tx.insert(s.auditLog).values({ schoolId: school.id, userId: user.id, userName: user.name, action: "Started free trial", detail: school.name });
    return { school, user };
  });
}

/** The usual departments and job titles. Each school can rename, remove or add its own. */
const DEPARTMENTS: Record<string, string[]> = {
  Administration: ["School owner", "Head teacher", "Deputy head teacher", "Secretary", "Receptionist", "IT officer"],
  Teaching: ["Head of subject", "Senior teacher", "Teacher", "Assistant teacher"],
  Finance: ["Bursar", "Accountant", "Cashier"],
  Library: ["Librarian", "Library assistant"],
  Boarding: ["Hostel manager", "Matron", "Patron", "Cook"],
  Transport: ["Transport manager", "Driver", "Driver's assistant"],
  "Support services": ["Nurse", "Cleaner", "Security guard", "Gardener", "Maintenance worker"],
};
export async function addDepartments(db: DB, schoolId: string) {
  const deps = await db.select().from(s.departments).where(eq(s.departments.schoolId, schoolId)); const missing = Object.keys(DEPARTMENTS).filter((name) => !deps.some((d) => d.name === name));
  if (missing.length) deps.push(...await db.insert(s.departments).values(missing.map((name) => ({ schoolId, name }))).returning());
  const id = (name: string) => deps.find((d) => d.name === name)!.id; const list = await db.select().from(s.positions).where(eq(s.positions.schoolId, schoolId));
  const jobs = Object.entries(DEPARTMENTS).flatMap(([dep, names]) => names.map((name) => ({ schoolId, name, departmentId: id(dep) }))).filter((j) => !list.some((p) => p.name === j.name && p.departmentId === j.departmentId));
  if (jobs.length) list.push(...await db.insert(s.positions).values(jobs).returning());
  return (dep: string, name: string) => ({ departmentId: id(dep), positionId: list.find((p) => p.departmentId === id(dep) && p.name === name)!.id });
}

export const DEFAULT_PLANS = [
  { name: "Starter", description: "The daily essentials for a small school.", monthlyPrice: 25, termPrice: 90, yearlyPrice: 250, studentLimit: 150, sort: 1, modules: ["attendance", "exams", "finance", "frontoffice"] },
  { name: "Standard", description: "For growing schools that teach and bill online.", monthlyPrice: 55, termPrice: 200, yearlyPrice: 550, studentLimit: 600, sort: 2, modules: ["attendance", "exams", "finance", "frontoffice", "learning", "library", "hr", "welfare"] },
  { name: "Complete", description: "Every part of the system, with no student limit.", monthlyPrice: 99, termPrice: 360, yearlyPrice: 990, studentLimit: null, sort: 3, modules: ["attendance", "exams", "finance", "frontoffice", "learning", "library", "hr", "welfare", "hostel", "transport", "inventory"] },
];
export async function ensurePlans(db: DB) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.plans);
  if (!n) await db.insert(s.plans).values(DEFAULT_PLANS);
}
