/** Rental status, modules and roles. Pure functions: no database, safe to unit test. */

export const ROLES = ["admin", "proprietor", "teacher", "accountant", "librarian", "receptionist", "hostel_manager", "student", "parent", "driver", "support"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<string, string> = {
  admin: "Administrator", proprietor: "Proprietor", teacher: "Teacher", accountant: "Accountant", librarian: "Librarian",
  receptionist: "Receptionist", hostel_manager: "Hostel manager", student: "Student", parent: "Parent",
  driver: "Driver", support: "Support staff", owner: "Platform owner",
};
export const STAFF_ROLES: Role[] = ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager"];
export const isStaffRole = (r: string) => (STAFF_ROLES as string[]).includes(r);
/** Drivers and support staff (cooks, cleaners, guards, nurses…) sign in to a small part: their department, messages, notices, payslips and leave. */
export const WORKER_ROLES: Role[] = ["driver", "support"];
export const isWorkerRole = (r: string) => (WORKER_ROLES as string[]).includes(r);
export const ALL_STAFF_ROLES: Role[] = [...STAFF_ROLES, ...WORKER_ROLES];
/** The school's proprietor oversees its money: they see the school's finances and approve large expenses. They are not staff,
    so they get no teaching, pupil or staff records, and nothing of any other school. Not the platform owner ("owner"). */
export const PROPRIETOR = "proprietor";
/** Who may see the school's money. Teachers and other staff don't. */
export const FINANCE_VIEW = ["admin", "accountant", "proprietor"];

/** Parts of the system a plan can include. Students, staff, classes and notices are always included. */
export const MODULES = {
  attendance: "Attendance and timetable",
  exams: "Exams and report cards",
  learning: "Homework, study materials and online exams",
  finance: "Fees, expenses and accounting",
  hr: "Payroll, loans and leave",
  library: "Library",
  hostel: "Hostel",
  transport: "Transport",
  inventory: "Inventory",
  frontoffice: "Admissions, enquiries and visitors",
  welfare: "Behaviour and health records",
  ai: "AI assistant and teacher tools",
} as const;
export type Module = keyof typeof MODULES;
export const ALL_MODULES = Object.keys(MODULES) as Module[];

export type RentState = "trial" | "active" | "grace" | "expired" | "suspended";
type Rentable = { trialEndsAt: Date; paidUntil: Date | null; suspendedAt: Date | null };
const DAY = 86_400_000;

export function rentState(school: Rentable, graceDays: number, now = new Date()) {
  const paidUntil = school.paidUntil && school.paidUntil > school.trialEndsAt ? school.paidUntil : null;
  const end = paidUntil ?? school.trialEndsAt;
  const daysLeft = Math.ceil((end.getTime() - now.getTime()) / DAY);
  let state: RentState;
  if (school.suspendedAt) state = "suspended";
  else if (now < school.trialEndsAt) state = "trial"; // still shown as a trial after paying early, but see freeTrial
  else if (now < end) state = "active";
  // Grace is for schools that have paid before. A finished trial locks straight away.
  else if (paidUntil && now.getTime() < end.getTime() + graceDays * DAY) state = "grace";
  else state = "expired";
  return { state, end, daysLeft, open: state === "trial" || state === "active" || state === "grace", paid: !!paidUntil };
}

/** A free trial opens everything. Once a school has paid, it gets what its plan includes, even on days left over from the trial. */
export const freeTrial = (rent: { state: RentState; paid: boolean }) => rent.state === "trial" && !rent.paid;
export function modulesFor(rent: { state: RentState; paid: boolean }, planModules: string[] | null | undefined): Module[] {
  if (freeTrial(rent)) return ALL_MODULES;
  if (!planModules) return ALL_MODULES; // access granted by hand without a plan
  return ALL_MODULES.filter((m) => planModules.includes(m));
}

export const CYCLES = { monthly: { label: "Monthly", months: 1 }, term: { label: "Per term", months: 4 }, yearly: { label: "Yearly", months: 12 } } as const;
export type Cycle = keyof typeof CYCLES;

/** Adds calendar months, keeping to the last day of shorter months. */
export function addMonths(d: Date, months: number) {
  const r = new Date(d); const day = r.getUTCDate();
  r.setUTCDate(1); r.setUTCMonth(r.getUTCMonth() + months);
  r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
  return r;
}
type Priced = { id: string; name: string; monthlyPrice: number };
/** Paid time a school still has, and what it becomes on another plan: the same money buys fewer days of a dearer plan and more of a cheaper one. Free trial days are not money, so they stay as they are. */
export function movedTime(school: Rentable, from: Priced | null | undefined, to: Priced | null | undefined, now = new Date()) {
  const paidFrom = school.trialEndsAt > now ? school.trialEndsAt : now;
  const left = school.paidUntil ? school.paidUntil.getTime() - paidFrom.getTime() : 0;
  if (left <= 0 || !from || !to || from.id === to.id || !(from.monthlyPrice > 0) || !(to.monthlyPrice > 0)) return null;
  const ms = left * (from.monthlyPrice / to.monthlyPrice);
  return { paidFrom, ms, daysBefore: Math.round(left / DAY), daysAfter: Math.round(ms / DAY) };
}
/** New time is added after whatever the school already has, so paying early never loses days. A change of plan starts now, with the paid time left converted by price. */
export function nextPeriod(school: Rentable, cycle: Cycle, now = new Date(), moved: ReturnType<typeof movedTime> = null) {
  const current = school.paidUntil && school.paidUntil > school.trialEndsAt ? school.paidUntil : school.trialEndsAt;
  const start = moved ? new Date(moved.paidFrom.getTime() + moved.ms) : current > now ? current : now;
  return { start: moved ? moved.paidFrom : start, end: addMonths(start, CYCLES[cycle].months) };
}
