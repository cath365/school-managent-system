import type { Ctx } from "./core";
import type { Module } from "./access";
import { RESOURCES } from "./resources";

const STAFF = ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager"];
const ALL = [...STAFF, "student", "parent"];
const WORKERS = ["driver", "support"]; // see access.ts
const FAMILY = ["student", "parent"];
type Page = { label: string; roles: string[]; module?: Module; familyLabel?: string; adminLabel?: string };

/** Screens with their own page. Simple record lists come from resources.ts. Each page also checks access itself. */
export const PAGES: Record<string, Page> = {
  assistant: { label: "AI assistant", roles: [...STAFF, "proprietor"], module: "ai" }, // lib/ai.ts
  "assistant/lesson": { label: "Plan a lesson with AI", roles: ["admin", "teacher"], module: "ai" },
  "report-cards/comments": { label: "Report comments with AI", roles: ["admin", "teacher"], module: "ai" },
  "assistant/usage": { label: "AI use", roles: ["admin"], module: "ai" },
  "student-import": { label: "Import students", roles: ["admin", "receptionist", "teacher"] },
  "parent-import": { label: "Import parents", roles: ["admin", "receptionist"] },
  "staff-import": { label: "Import staff", roles: ["admin"] },
  promotion: { label: "Promotion", roles: ["admin"] },
  graduation: { label: "Graduation", roles: ["admin", "receptionist"] },
  "id-cards": { label: "ID cards", roles: ["admin", "receptionist"] },
  "staff-placement": { label: "Place workers", roles: ["admin"] },
  team: { label: "My department", adminLabel: "Department dashboards", roles: [...STAFF, ...WORKERS] },
  attendance: { label: "Attendance register", roles: ["admin", "teacher", ...FAMILY], module: "attendance", familyLabel: "Attendance" },
  "attendance-report": { label: "Attendance report", roles: ["admin", "teacher"], module: "attendance" },
  "staff-attendance": { label: "Staff attendance", roles: ["admin"], module: "attendance" },
  timetable: { label: "Class timetable", roles: ALL, module: "attendance" },
  marks: { label: "Enter marks", roles: ["admin", "teacher"], module: "exams" },
  results: { label: "Result sheet", roles: ["admin", "teacher"], module: "exams" },
  "report-cards": { label: "Report cards", roles: ["admin", "teacher", ...FAMILY], module: "exams" },
  "report-design": { label: "Report card design", roles: ["admin"], module: "exams" },
  invoices: { label: "Invoices", roles: ["admin", "accountant", ...FAMILY], module: "finance", familyLabel: "School fees" },
  "invoices/new": { label: "Create invoices", roles: ["admin", "accountant"], module: "finance" },
  payments: { label: "Payments received", roles: ["admin", "accountant"], module: "finance" },
  "fees-due": { label: "Unpaid fees", roles: ["admin", "accountant"], module: "finance" },
  "mobile-money": { label: "Online payments", roles: ["admin", "accountant"], module: "finance" },
  refunds: { label: "Refunds", roles: ["admin", "accountant"], module: "finance" },
  "payment-plans": { label: "Payment plans", roles: ["admin", "accountant", "proprietor"], module: "finance" },
  discounts: { label: "Sibling discounts", roles: ["admin", "accountant", "proprietor"], module: "finance" },
  "payment-checks": { label: "Payment checks", roles: ["admin", "accountant"], module: "finance" },
  accounts: { label: "Income and expenses", roles: ["admin", "accountant"], module: "finance" },
  proprietor: { label: "Proprietor dashboard", adminLabel: "Financial oversight", roles: ["proprietor", "admin"], module: "finance" },
  approvals: { label: "Expense approvals", roles: ["admin", "accountant", "proprietor"], module: "finance" },
  purchasing: { label: "Purchasing", roles: ["admin", "accountant", "proprietor"], module: "finance" },
  "finance-reports": { label: "Financial reports", roles: ["admin", "accountant", "proprietor"], module: "finance" },
  "finance-activity": { label: "Financial activity", roles: ["admin", "proprietor"], module: "finance" },
  "finance-settings": { label: "Approval limits and alerts", roles: ["admin", "proprietor"], module: "finance" },
  payroll: { label: "Payroll", roles: ["admin", "accountant"], module: "hr" },
  "pay-summary": { label: "Yearly pay summary", roles: ["admin", "accountant"], module: "hr" },
  "my-payslips": { label: "My payslips", roles: [...STAFF, ...WORKERS], module: "hr" },
  "book-loans": { label: "Borrowed books", roles: ["admin", "librarian", ...FAMILY], module: "library" },
  calendar: { label: "Calendar", roles: [...ALL, ...WORKERS] },
  sms: { label: "SMS", roles: ["admin", "accountant", "receptionist"] },
  messages: { label: "Messages", roles: [...ALL, ...WORKERS, "proprietor"] },
  reports: { label: "Reports", roles: ["admin"] },
  users: { label: "Logins", roles: ["admin"] },
  activity: { label: "Activity log", roles: ["admin"] },
  website: { label: "School website", roles: ["admin"] },
  posters: { label: "Social media posters", roles: ["admin", "receptionist"] },
  bus: { label: "Where is the bus", roles: ["admin", "receptionist", "proprietor", "parent", "student"], module: "transport" },
  "bus/drive": { label: "Drive the bus", roles: ["driver", "admin", "receptionist"], module: "transport" }, // lib/bus.ts DRIVE_ROLES
  "bus/go": { label: "Find the way", roles: ["driver", "admin", "receptionist", "proprietor"], module: "transport" },
  "bus/spots": { label: "Pick-up points", roles: ["admin", "receptionist", "driver"], module: "transport" },
  "bus/trackers": { label: "GPS trackers", roles: ["admin"], module: "transport" },
  "website-visitors": { label: "Website visitors", roles: ["admin"] },
  "date-stamp": { label: "Date stamp", roles: ["admin"] },
  settings: { label: "School settings", roles: ["admin"] },
  subscription: { label: "Subscription", roles: ["admin"] },
  statements: { label: "Platform statements", roles: ["admin", "accountant"] },
  support: { label: "Get help", roles: ["admin"] },
};
const GROUPS: [string, string, string[]][] = [
  ["AI assistant", "ai", ["assistant", "assistant/lesson", "report-cards/comments", "assistant/usage"]],
  ["Students", "students", ["students", "student-import", "promotion", "graduation", "id-cards", "certificates", "student-categories", "alumni"]],
  ["Parents", "parents", ["parents", "parent-import"]],
  ["Staff", "staff", ["team", "teachers", "librarians", "accountants", "receptionists", "hostel-managers", "staff", "staff-import", "staff-placement", "departments", "positions"]],
  ["Classes", "classes", ["years", "terms", "classes", "sections", "subjects", "class-subjects", "syllabus", "timetable"]],
  ["Attendance", "attendance", ["attendance", "attendance-report", "staff-attendance"]],
  ["Learning", "learning", ["homework", "materials", "lesson-plans", "live-classes", "online-exams"]],
  ["Exams", "exams", ["exams", "exam-schedule", "marks", "results", "report-cards", "report-design", "grades"]],
  ["Fees and accounts", "finance", ["invoices", "invoices/new", "payments", "mobile-money", "refunds", "payment-checks", "fees-due", "payment-plans", "bursaries", "discounts", "fee-structure", "fee-types", "expenses", "expense-categories", "other-income", "accounts"]],
  ["Financial oversight", "oversight", ["proprietor", "approvals", "purchasing", "suppliers", "budgets", "finance-reports", "finance-activity", "finance-settings"]],
  ["Payroll and leave", "hr", ["payroll", "pay-summary", "my-payslips", "loans", "leave", "awards"]],
  ["Library", "library", ["books", "book-loans", "book-categories"]],
  ["Hostel", "hostel", ["hostels", "hostel-rooms", "hostel-allocations"]],
  ["Transport", "transport", ["bus", "bus/drive", "bus/go", "routes", "vehicles", "transport-allocations", "bus/spots", "bus/trackers"]],
  ["Inventory", "inventory", ["inventory"]],
  ["Front office", "frontoffice", ["applications", "enquiries", "enquiry-categories", "visitors", "complaints"]],
  ["Student welfare", "welfare", ["behaviour", "health"]],
  ["Communication", "communication", ["notices", "messages", "sms", "posters", "calendar", "events", "media"]],
  ["School website", "website", ["website", "website-visitors"]],
  ["Reports", "reports", ["reports"]],
  ["Settings", "settings", ["settings", "date-stamp", "users", "subscription", "statements", "support", "activity"]],
];
type Item = { href: string; label: string; locked?: Module };
/** The menu. With showLocked, parts the school's plan leaves out are listed too, and lead to a page that says which plans have them. */
export function navFor(ctx: Ctx, showLocked = false) {
  const family = FAMILY.includes(ctx.role);
  return GROUPS.map(([label, icon, keys]) => ({
    label, icon,
    items: keys.flatMap((key): Item[] => {
      const page = PAGES[key]; const res = RESOURCES[key];
      const roles = page ? page.roles : [...res.read, ...(res.self?.roles ?? [])];
      const part = page ? page.module : res.module; const locked = !ctx.has(part);
      if (!roles.includes(ctx.role) || (locked && !showLocked)) return [];
      return [{ href: locked ? `/app/denied?plan=${part}` : `/app/${key}`, ...(locked && { locked: part! }), label: page ? (family && page.familyLabel) || (ctx.role === "admin" && page.adminLabel) || page.label : res.many }];
    }),
  })).filter((g) => g.items.length);
}
/** Guard for a page listed above. */
export const guard = (key: keyof typeof PAGES | string) => ({ roles: PAGES[key].roles, module: PAGES[key].module });
