import type { PgTable } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import type { Module } from "./access";
import { ALL_CERTS, PAPER_COLORS } from "./papers";
import { CHARGE_TYPES } from "./charges";

export type FieldType = "text" | "long" | "int" | "money" | "date" | "time" | "select" | "ref" | "bool" | "file" | "image" | "email" | "tel" | "url";
export type Field = {
  name: string; label: string; type: FieldType; required?: boolean; hint?: string;
  options?: Record<string, string>; ref?: RefName; def?: string | number | boolean;
  list?: boolean; filter?: boolean; min?: number; max?: number;
  access?: "school" | "staff"; // who may open an uploaded file
  managerOnly?: boolean;       // hidden when someone fills in their own record
  readOnly?: boolean;          // shown, but set by the system rather than typed in
  confidential?: boolean;      // shown only to people who can edit
  wallet?: boolean;            // a mobile money number, checked and written +260971234567: lib/wallet.ts
};
export type Resource = {
  key: string; table: PgTable & Record<string, any>; one: string; many: string; intro?: string; module?: Module;
  read: string[]; write: string[];
  /** Who may remove records. Everyone who may write, unless set. */
  remove?: string[];
  /** Staff who may add and see only their own records (leave requests). */
  self?: { roles: string[] };
  /** class: teachers, students and parents see only their classes. student: families see only their own child. */
  scope?: "class" | "student" | "audience";
  fields: Field[]; title: (r: any) => string; search: string[]; order: { by: string; desc?: boolean }[];
  fixed?: Record<string, string>;
  links?: (r: any, role: string) => { label: string; href: string }[];
  removeHint?: string;
};

/** Bursary kinds and what a discount comes off: lib/discounts.ts */
export const BURSARY_KINDS = { percent: "Percentage of the fees", amount: "Fixed amount each term" };
export const COVERS = { fees: "School fees only", all: "Every charge, boarding and bus fares too" };
const MGMT = ["admin"];
const STAFF = ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager"];
const TEACH = ["admin", "teacher"];
const FRONT = ["admin", "receptionist"];
const MONEY = ["admin", "accountant"];
const MONEY_VIEW = [...MONEY, "proprietor"]; // the proprietor sees the school's money and changes none of it here
const LIB = ["admin", "librarian"];
const HOSTEL = ["admin", "hostel_manager"];
const FAMILY = ["student", "parent"];
const ALL = [...STAFF, ...FAMILY];
const WORKERS = ["driver", "support"]; // sign in only to the shared parts
const EVERYONE = [...ALL, ...WORKERS];

const GENDER = { female: "Female", male: "Male" };
export const METHODS: Record<string, string> = { cash: "Cash", bank: "Bank transfer", mobile: "Mobile money", card: "Card", cheque: "Cheque" };
/** An expense from asking to paying: lib/approvals.ts. Approved is not paid. */
export const EXPENSE_STATUS: Record<string, string> = { draft: "Draft", submitted: "Submitted", pending: "Pending approval", approved: "Approved", rejected: "Rejected", payment_pending: "Payment pending", paid: "Paid", cancelled: "Cancelled" };

/* Things other records can point at. `big` lists are searched as you type instead of loaded whole. */
export type RefName = "years" | "terms" | "departments" | "positions" | "staff" | "classes" | "sections" | "subjects" | "parents" | "studentCategories" | "students"
  | "exams" | "feeTypes" | "expenseCategories" | "suppliers" | "bookCategories" | "books" | "hostels" | "hostelRooms" | "vehicles" | "routes" | "enquiryCategories";
export const REFS: Record<RefName, { table: PgTable & Record<string, any>; parts: string[]; parent?: { ref: RefName; key: string }; order: string[]; big?: boolean; active?: boolean }> = {
  years: { table: s.years, parts: ["name"], order: ["startsOn"] },
  terms: { table: s.terms, parts: ["name"], parent: { ref: "years", key: "yearId" }, order: ["startsOn"] },
  departments: { table: s.departments, parts: ["name"], order: ["name"] },
  positions: { table: s.positions, parts: ["name"], parent: { ref: "departments", key: "departmentId" }, order: ["name"] },
  staff: { table: s.staff, parts: ["firstName", "lastName"], order: ["firstName"], active: true },
  classes: { table: s.classes, parts: ["name"], order: ["level", "name"] },
  sections: { table: s.sections, parts: ["name"], parent: { ref: "classes", key: "classId" }, order: ["name"] },
  subjects: { table: s.subjects, parts: ["name"], order: ["name"] },
  parents: { table: s.parents, parts: ["name", "phone"], order: ["name"], big: true },
  studentCategories: { table: s.studentCategories, parts: ["name"], order: ["name"] },
  students: { table: s.students, parts: ["firstName", "lastName", "admissionNo"], order: ["firstName"], big: true, active: true },
  exams: { table: s.exams, parts: ["name"], parent: { ref: "terms", key: "termId" }, order: ["createdAt"] },
  feeTypes: { table: s.feeTypes, parts: ["name"], order: ["name"] },
  expenseCategories: { table: s.expenseCategories, parts: ["name"], order: ["name"] },
  suppliers: { table: s.suppliers, parts: ["name"], order: ["name"] },
  bookCategories: { table: s.bookCategories, parts: ["name"], order: ["name"] },
  books: { table: s.books, parts: ["title", "author"], order: ["title"], big: true },
  hostels: { table: s.hostels, parts: ["name"], order: ["name"] },
  hostelRooms: { table: s.hostelRooms, parts: ["name"], parent: { ref: "hostels", key: "hostelId" }, order: ["name"] },
  vehicles: { table: s.vehicles, parts: ["plate", "model"], order: ["plate"] },
  routes: { table: s.routes, parts: ["name"], order: ["name"] },
  enquiryCategories: { table: s.enquiryCategories, parts: ["name"], order: ["name"] },
};

const f = (name: string, label: string, type: FieldType, more: Partial<Field> = {}): Field => ({ name, label, type, ...more });
const ref = (name: string, label: string, r: RefName, more: Partial<Field> = {}): Field => ({ name, label, type: "ref", ref: r, ...more });
const sel = (name: string, label: string, options: Record<string, string>, more: Partial<Field> = {}): Field => ({ name, label, type: "select", options, ...more });
const R = { required: true } as const, L = { list: true } as const, RL = { required: true, list: true } as const;
const full = (r: any) => `${r.firstName} ${r.lastName}`;

const staffFields = (withRole: boolean): Field[] => [
  f("firstName", "First name", "text", R), f("lastName", "Last name", "text", R),
  f("staffNo", "Staff number", "text", { list: true, hint: "Leave empty to number automatically" }),
  ...(withRole ? [sel("role", "Role", { teacher: "Teacher", accountant: "Accountant", librarian: "Librarian", receptionist: "Receptionist", hostel_manager: "Hostel manager", admin: "Administrator", driver: "Driver", support: "Support staff" }, { ...RL, filter: true, hint: "Decides which screens they can open" })] : []),
  ref("departmentId", "Department", "departments", { ...RL, filter: true }), ref("positionId", "Position", "positions", { ...RL, filter: true, hint: "Their job title" }),
  sel("gender", "Gender", GENDER), f("birthDate", "Date of birth", "date"),
  f("phone", "Phone", "tel", L), f("email", "Email", "email", { list: true, hint: "Used to sign in" }), f("address", "Address", "text"),
  f("qualification", "Qualification", "text"), f("joinedOn", "Joined on", "date", { def: "today" }),
  f("basicSalary", "Basic salary (monthly)", "money", { def: 0, min: 0, confidential: true }), f("allowances", "Allowances (monthly)", "money", { def: 0, min: 0, confidential: true }),
  f("deductions", "Deductions (monthly)", "money", { def: 0, min: 0, confidential: true }),
  f("bankName", "Bank", "text", { confidential: true }), f("bankAccount", "Account number", "text", { confidential: true }),
  f("momoNumber", "Mobile money number", "tel", { confidential: true, wallet: true, hint: "Salary can be sent to this number. Airtel, MTN or Zamtel." }),
  f("nrc", "NRC number", "text", { confidential: true, hint: "National registration card, for the monthly returns" }), f("tpin", "TPIN", "text", { confidential: true, hint: "Their ZRA taxpayer number" }),
  f("napsaNo", "NAPSA number", "text", { confidential: true }), f("nhimaNo", "NHIMA number", "text", { confidential: true }),
  f("paysPaye", "Pays PAYE", "bool", { def: true, confidential: true, hint: "Untick only if ZRA has exempted them" }), f("paysNapsa", "Pays NAPSA", "bool", { def: true, confidential: true, hint: "Untick for workers NAPSA does not cover, such as those past retirement age" }),
  f("paysNhima", "Pays NHIMA", "bool", { def: true, confidential: true }),
  f("photoId", "Photo", "image"), sel("status", "Status", { active: "Active", left: "Left" }, { ...RL, def: "active", filter: true }),
];
const staffResource = (key: string, one: string, many: string, role?: string): Resource => ({
  key, table: s.staff, one, many, read: ["admin", "accountant", "receptionist"], write: MGMT, fields: staffFields(!role), title: full,
  search: ["firstName", "lastName", "staffNo", "phone", "email"], order: [{ by: "firstName" }], fixed: role ? { role } : undefined,
  removeHint: "To keep their history, edit the record and set the status to Left.",
});
const learning: Field[] = [
  f("title", "Title", "text", RL), ref("classId", "Class", "classes", { ...RL, filter: true }), ref("subjectId", "Subject", "subjects", { ...RL, filter: true }),
];
const nameOnly: Field[] = [f("name", "Name", "text", RL)];
const nameDesc: Field[] = [...nameOnly, f("description", "Description", "text", L)];
const byName = [{ by: "name" }];

const list: Resource[] = [
  /* Academics */
  { key: "years", table: s.years, one: "Academic session", many: "Academic sessions", intro: "The school year. The current one is used for new records across the system.", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: [{ by: "startsOn", desc: true }],
    fields: [f("name", "Name", "text", { ...RL, hint: "For example 2026/2027" }), f("startsOn", "Starts", "date", RL), f("endsOn", "Ends", "date", RL), f("isCurrent", "Current session", "bool", L)] },
  { key: "terms", table: s.terms, one: "Term", many: "Terms", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: [{ by: "startsOn", desc: true }],
    fields: [ref("yearId", "Academic session", "years", { ...RL, filter: true }), f("name", "Name", "text", RL), f("startsOn", "Starts", "date", RL), f("endsOn", "Ends", "date", RL), f("isCurrent", "Current term", "bool", L)] },
  { key: "departments", table: s.departments, one: "Department", many: "Departments", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: byName, removeHint: "Move its workers and positions to another department first.", links: (r, role) => role === "admin" ? [{ label: "Dashboard", href: `/app/team/${r.id}` }] : [],
    fields: [...nameOnly, ref("headId", "Head of department", "staff", L), f("description", "Description", "text", L)] },
  { key: "positions", table: s.positions, one: "Position", many: "Positions", intro: "The job titles in your school, such as Secretary or Senior teacher.", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: byName, removeHint: "Give its workers another position first.",
    fields: [...nameOnly, ref("departmentId", "Department", "departments", { list: true, filter: true, hint: "Leave empty if every department can use it" }), f("description", "Description", "text", L)] },
  { key: "classes", table: s.classes, one: "Class", many: "Classes", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: [{ by: "level" }, { by: "name" }],
    fields: [f("name", "Name", "text", RL), f("level", "Order", "int", { ...RL, def: 1, min: 0, max: 99, hint: "1 for the lowest class. Promotion suggests the next number." }), ref("teacherId", "Class teacher", "staff", L)] },
  { key: "sections", table: s.sections, one: "Section", many: "Sections", intro: "Split a class into streams such as A and B.", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name"], order: byName,
    fields: [ref("classId", "Class", "classes", { ...RL, filter: true }), f("name", "Name", "text", RL), f("capacity", "Seats", "int", { list: true, min: 1 }), ref("teacherId", "Section teacher", "staff", L)] },
  { key: "subjects", table: s.subjects, one: "Subject", many: "Subjects", read: STAFF, write: MGMT, title: (r) => r.name, search: ["name", "code"], order: byName,
    fields: [f("name", "Name", "text", RL), f("code", "Code", "text", L), sel("kind", "Type", { core: "Core", elective: "Elective", practical: "Practical" }, { ...RL, def: "core" })] },
  { key: "class-subjects", table: s.classSubjects, one: "Class subject", many: "Class subjects", intro: "Which subjects each class takes, and who teaches them. Teachers can only enter marks for the subjects given to them here.", read: STAFF, write: MGMT, scope: "class", title: () => "Class subject", search: [], order: [{ by: "createdAt" }],
    fields: [ref("classId", "Class", "classes", { ...RL, filter: true }), ref("subjectId", "Subject", "subjects", { ...RL, filter: true }), ref("staffId", "Teacher", "staff", { list: true, filter: true })] },
  { key: "syllabus", table: s.syllabi, one: "Syllabus", many: "Academic syllabus", read: [...TEACH, ...FAMILY], write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "createdAt", desc: true }],
    fields: [...learning, f("content", "Topics", "long"), f("fileId", "File", "file", L)] },
  { key: "lesson-plans", table: s.lessonPlans, one: "Lesson plan", many: "Lesson plans", module: "learning", read: TEACH, write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "day", desc: true }],
    fields: [...learning, f("day", "Date", "date", { ...RL, def: "today" }), f("objectives", "Objectives", "long"), f("activities", "Activities", "long"), sel("status", "Status", { planned: "Planned", taught: "Taught" }, { ...RL, def: "planned", filter: true })] },
  { key: "materials", table: s.materials, one: "Study material", many: "Study materials", module: "learning", read: [...TEACH, "librarian", ...FAMILY], write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "createdAt", desc: true }],
    fields: [...learning, f("description", "Description", "long"), f("url", "Link", "url"), f("fileId", "File", "file", L)] },
  { key: "live-classes", table: s.liveClasses, one: "Live class", many: "Live classes", intro: "Share a Zoom, Google Meet or Teams link with a class.", module: "learning", read: [...TEACH, ...FAMILY], write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "day", desc: true }],
    fields: [...learning, f("day", "Date", "date", { ...RL, def: "today" }), f("startsAt", "Starts at", "time", RL), f("url", "Meeting link", "url", RL)] },
  { key: "homework", table: s.assignments, one: "Homework", many: "Homework", module: "learning", read: [...TEACH, ...FAMILY], write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "dueOn", desc: true }],
    links: (r, role) => [{ label: role === "student" ? "Hand in" : role === "parent" ? "Progress" : "Submissions", href: `/app/homework/${r.id}/submissions` }],
    fields: [...learning, f("instructions", "Instructions", "long"), f("dueOn", "Due on", "date", RL), f("maxMarks", "Marks out of", "int", { required: true, def: 20, min: 1 }), f("fileId", "File", "file")] },

  /* People */
  { key: "students", table: s.students, one: "Student", many: "Students", read: STAFF, write: [...FRONT, "teacher"], remove: FRONT, scope: "class", title: full, search: ["firstName", "lastName", "admissionNo", "phone"], order: [{ by: "firstName" }],
    removeHint: "To keep their history, edit the record and set the status to Left.",
    fields: [f("firstName", "First name", "text", R), f("lastName", "Last name", "text", R), f("admissionNo", "Admission number", "text", { list: true, hint: "Leave empty to number automatically" }),
      ref("classId", "Class", "classes", { ...RL, filter: true }), ref("sectionId", "Section", "sections", { list: true, filter: true }), f("rollNo", "Roll number", "text"),
      ref("parentId", "Parent or guardian", "parents", L), sel("gender", "Gender", GENDER, { list: true, filter: true }), f("birthDate", "Date of birth", "date"),
      ref("categoryId", "Category", "studentCategories"), f("house", "House", "text"), f("admittedOn", "Admitted on", "date", { def: "today" }),
      f("phone", "Phone", "tel"), f("email", "Email", "email"), f("address", "Address", "text"), f("nationality", "Nationality", "text"), f("religion", "Religion", "text"),
      sel("bloodGroup", "Blood group", Object.fromEntries(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((x) => [x, x]))), f("medicalNotes", "Medical notes", "long"), f("previousSchool", "Previous school", "text"),
      f("photoId", "Photo", "image"), sel("status", "Status", { active: "Active", alumni: "Alumni", left: "Left" }, { ...RL, def: "active", filter: true })] },
  { key: "alumni", table: s.students, one: "Alumnus", many: "Alumni", intro: "Students who graduated. Use Promotion to move a final-year class here.", read: FRONT, write: FRONT, fixed: { status: "alumni" }, title: full, search: ["firstName", "lastName", "admissionNo"], order: [{ by: "graduationYear", desc: true }],
    removeHint: "Alumni with marks or fees on record can't be removed.",
    fields: [f("firstName", "First name", "text", R), f("lastName", "Last name", "text", R), f("admissionNo", "Admission number", "text", L), f("graduationYear", "Graduated in", "int", { list: true, min: 1900, max: 2200 }), f("occupation", "Occupation", "text", L), f("phone", "Phone", "tel", L), f("email", "Email", "email", L), f("address", "Address", "text")] },
  { key: "parents", table: s.parents, one: "Parent", many: "Parents", read: [...FRONT, "accountant", "teacher"], write: [...FRONT, "teacher"], remove: FRONT, title: (r) => r.name, search: ["name", "phone", "email"], order: byName,
    fields: [f("name", "Full name", "text", RL), sel("relation", "Relation", { mother: "Mother", father: "Father", parent: "Parent", guardian: "Guardian", sponsor: "Sponsor" }, { ...RL, def: "parent" }), f("phone", "Phone", "tel", L), f("email", "Email", "email", { list: true, hint: "Used to sign in. Phone is used when there is no email." }), f("occupation", "Occupation", "text"), f("address", "Address", "text")] },
  staffResource("staff", "Staff member", "All staff"), staffResource("teachers", "Teacher", "Teachers", "teacher"), staffResource("librarians", "Librarian", "Librarians", "librarian"),
  staffResource("accountants", "Accountant", "Accountants", "accountant"), staffResource("receptionists", "Receptionist", "Receptionists", "receptionist"), staffResource("hostel-managers", "Hostel manager", "Hostel managers", "hostel_manager"),
  { key: "student-categories", table: s.studentCategories, one: "Student category", many: "Student categories", read: STAFF, write: FRONT, title: (r) => r.name, search: ["name"], order: byName, fields: nameDesc },

  /* Exams */
  { key: "exams", table: s.exams, one: "Exam", many: "Exams", module: "exams", intro: "Students and parents see results only after you publish the exam.", read: TEACH, write: MGMT, title: (r) => r.name, search: ["name"], order: [{ by: "createdAt", desc: true }],
    links: (r) => [{ label: "Enter marks", href: `/app/marks?exam=${r.id}` }, { label: "Result sheet", href: `/app/results?exam=${r.id}` }],
    fields: [f("name", "Name", "text", RL), ref("termId", "Term", "terms", { ...RL, filter: true }), f("startsOn", "Starts", "date", L), f("endsOn", "Ends", "date", L), f("weight", "Weight in term result", "int", { ...RL, def: 100, min: 1, max: 1000, hint: "For example 40 for a mid-term and 60 for the final" }), f("published", "Results published", "bool", L)] },
  { key: "exam-schedule", table: s.examSchedule, one: "Exam sitting", many: "Exam timetable", module: "exams", read: [...TEACH, ...FAMILY], write: MGMT, scope: "class", title: () => "Exam sitting", search: ["room"], order: [{ by: "day", desc: true }, { by: "startsAt" }],
    fields: [ref("examId", "Exam", "exams", { ...RL, filter: true }), ref("classId", "Class", "classes", { ...RL, filter: true }), ref("subjectId", "Subject", "subjects", RL), f("day", "Date", "date", RL), f("startsAt", "Starts at", "time", L), f("endsAt", "Ends at", "time", L), f("room", "Room", "text", L)] },
  { key: "grades", table: s.gradeScales, one: "Grade", many: "Grading scale", module: "exams", intro: "A score gets the highest grade whose minimum it reaches.", read: TEACH, write: MGMT, title: (r) => r.name, search: ["name"], order: [{ by: "minPercent", desc: true }],
    fields: [f("name", "Grade", "text", RL), f("minPercent", "From (%)", "int", { ...RL, min: 0, max: 100 }), f("points", "Points", "int", L), f("remark", "Remark", "text", L)] },
  { key: "online-exams", table: s.quizzes, one: "Online exam", many: "Online exams", module: "learning", intro: "Exams students write on a phone or computer. Multiple-choice answers mark themselves, and you mark written answers.", read: [...TEACH, ...FAMILY], write: TEACH, scope: "class", title: (r) => r.title, search: ["title"], order: [{ by: "opensOn", desc: true }],
    links: (r, role) => role === "student" ? [{ label: "Open exam", href: `/app/online-exams/${r.id}/take` }] : role === "parent" ? [] : [{ label: "Questions and results", href: `/app/online-exams/${r.id}/questions` }, { label: "Share with students", href: `/app/online-exams/${r.id}/questions#share` }],
    fields: [...learning, f("minutes", "Minutes allowed", "int", { ...RL, def: 30, min: 1, max: 600 }), f("opensOn", "Opens", "date", { ...RL, def: "today" }), f("closesOn", "Closes", "date", RL), f("published", "Visible to students", "bool", L), f("camera", "Camera on while students write", "bool", { def: true, hint: "Students need a phone or computer with a camera. A photo is taken every minute or two, and kept for 30 days." })] },

  /* Finance */
  { key: "fee-types", table: s.feeTypes, one: "Fee type", many: "Fee types", module: "finance", read: MONEY_VIEW, write: MONEY, title: (r) => r.name, search: ["name"], order: byName, fields: [...nameDesc, sel("category", "Type of charge", CHARGE_TYPES, { ...RL, def: "fees", filter: true, hint: "Used to tell your income apart in reports" })] },
  { key: "fee-structure", table: s.feeStructures, one: "Class fee", many: "Fee structure", module: "finance", intro: "What each class pays each term. “Create invoices” bills from this list.", read: MONEY_VIEW, write: MONEY, title: () => "Class fee", search: [], order: [{ by: "createdAt", desc: true }],
    fields: [ref("termId", "Term", "terms", { ...RL, filter: true }), ref("classId", "Class", "classes", { ...RL, filter: true }), ref("feeTypeId", "Fee type", "feeTypes", { ...RL, filter: true }), f("amount", "Amount", "money", { ...RL, min: 0 })] },
  { key: "expenses", table: s.expenses, one: "Expense", many: "Expenses", module: "finance", read: MONEY_VIEW, write: MONEY, title: (r) => r.title, search: ["title", "reference"], order: [{ by: "spentOn", desc: true }],
    intro: "Once approvals are on (Approval limits and alerts), a new expense is a draft until it is sent for approval, and it counts as money out only once it is paid. A paid expense is corrected by reversing it, never by changing its amount.",
    fields: [f("title", "Title", "text", RL), ref("categoryId", "Category", "expenseCategories", { list: true, filter: true }), ref("departmentId", "Department", "departments", { filter: true }), ref("supplierId", "Supplier", "suppliers"), f("amount", "Amount", "money", { ...RL, min: 0 }), f("spentOn", "Date", "date", { ...RL, def: "today", hint: "The day it was paid, or is to be paid" }), sel("method", "Paid by", METHODS, L), f("reference", "Reference", "text"), f("fileId", "Receipt", "file", { access: "staff" }), f("notes", "Notes", "long"),
      sel("status", "Status", EXPENSE_STATUS, { list: true, filter: true, readOnly: true }), f("requestedName", "Asked for by", "text", { readOnly: true })] },
  { key: "suppliers", table: s.suppliers, one: "Supplier", many: "Suppliers", module: "finance", intro: "Who the school buys from. Their quotations are compared under Purchasing.", read: MONEY_VIEW, write: MONEY, title: (r) => r.name, search: ["name", "supplies", "phone"], order: byName, removeHint: "Mark the supplier as not active instead.",
    fields: [f("name", "Name", "text", RL), f("supplies", "What they supply", "text", L), f("contact", "Contact person", "text"), f("phone", "Phone", "tel", L), f("email", "Email", "email"), f("address", "Address", "text"), f("active", "Active", "bool", { list: true, def: true }), f("notes", "Notes", "long")] },
  { key: "budgets", table: s.budgets, one: "Budget", many: "Budgets", module: "finance", intro: "What the school means to spend on a category or a department between two dates. Spending is counted from paid expenses under Purchasing.", read: MONEY_VIEW, write: MONEY, title: (r) => r.name, search: ["name"], order: [{ by: "startsOn", desc: true }],
    fields: [f("name", "Name", "text", RL), ref("categoryId", "Category", "expenseCategories", { list: true, filter: true, hint: "Leave empty to count every category" }), ref("departmentId", "Department", "departments", { list: true, filter: true, hint: "Leave empty to count every department" }), f("startsOn", "From", "date", RL), f("endsOn", "To", "date", RL), f("amount", "Amount", "money", { ...RL, min: 0 }), f("notes", "Notes", "long")] },
  { key: "expense-categories", table: s.expenseCategories, one: "Expense category", many: "Expense categories", module: "finance", read: MONEY_VIEW, write: MONEY, title: (r) => r.name, search: ["name"], order: byName, fields: nameOnly },
  { key: "bursaries", table: s.bursaries, one: "Bursary", many: "Bursaries", intro: "A student's standing discount: a bursary, scholarship or staff child's place. It comes off their invoices when they are made, if the box is ticked.", module: "finance", read: MONEY_VIEW, write: MONEY, title: (r) => r.name, search: ["name", "sponsor"], order: [{ by: "fromDay", desc: true }],
    fields: [ref("studentId", "Student", "students", RL), f("name", "Name", "text", { ...RL, hint: "For example CDF bursary, Staff child or Church scholarship" }), f("sponsor", "Paid by", "text", { list: true, hint: "Who pays the rest, if anyone" }),
      sel("kind", "Kind", BURSARY_KINDS, { ...RL, def: "percent" }), f("value", "Percentage, or amount each term", "money", { ...RL, min: 0, hint: "50 means 50% for a percentage, or 50 each term for a fixed amount" }),
      sel("covers", "Comes off", COVERS, { ...RL, def: "fees" }), f("fromDay", "From", "date", { ...RL, def: "today" }), f("untilDay", "Until", "date", { list: true, hint: "Leave empty while it lasts" }), f("note", "Note", "long")] },
  { key: "other-income", table: s.otherIncome, one: "Other income", many: "Other income", intro: "Money that isn't school fees: donations, hall hire, uniform sales.", module: "finance", read: MONEY_VIEW, write: MONEY, title: (r) => r.title, search: ["title", "source"], order: [{ by: "receivedOn", desc: true }],
    fields: [f("title", "Title", "text", RL), f("source", "Received from", "text", L), f("amount", "Amount", "money", { ...RL, min: 0 }), f("receivedOn", "Date", "date", { ...RL, def: "today" }), f("reference", "Reference", "text"), f("notes", "Notes", "long")] },

  /* HR */
  { key: "loans", table: s.loans, one: "Staff loan", many: "Staff loans", intro: "Repayments come off the payslip each month until the loan is settled.", module: "hr", read: MONEY, write: MONEY, title: () => "Staff loan", search: ["reason"], order: [{ by: "issuedOn", desc: true }],
    fields: [ref("staffId", "Staff member", "staff", { ...RL, filter: true }), f("amount", "Amount", "money", { ...RL, min: 1 }), f("monthlyRepayment", "Monthly repayment", "money", { ...RL, min: 1 }), f("repaid", "Repaid so far", "money", { list: true, def: 0, min: 0, hint: "Updated when a payslip is paid" }), f("issuedOn", "Given on", "date", { ...RL, def: "today" }), f("reason", "Reason", "text"), sel("status", "Status", { active: "Active", settled: "Settled", cancelled: "Cancelled" }, { ...RL, def: "active", filter: true })] },
  { key: "leave", table: s.leaves, one: "Leave request", many: "Leave requests", module: "hr", read: MGMT, write: MGMT, self: { roles: [...STAFF, ...WORKERS] }, title: () => "Leave request", search: ["reason"], order: [{ by: "fromDay", desc: true }],
    fields: [ref("staffId", "Staff member", "staff", { ...RL, filter: true, managerOnly: true }), sel("kind", "Type", { annual: "Annual", sick: "Sick", maternity: "Maternity or paternity", study: "Study", unpaid: "Unpaid", other: "Other" }, RL), f("fromDay", "From", "date", RL), f("toDay", "To", "date", RL), f("reason", "Reason", "long"), sel("status", "Status", { pending: "Waiting", approved: "Approved", rejected: "Rejected" }, { ...RL, def: "pending", filter: true, managerOnly: true }), f("decision", "Reply", "text", { managerOnly: true })] },
  { key: "awards", table: s.awards, one: "Award", many: "Awards", module: "hr", read: STAFF, write: MGMT, title: (r) => r.title, search: ["title", "recipient"], order: [{ by: "givenOn", desc: true }],
    fields: [f("title", "Award", "text", RL), f("recipient", "Given to", "text", RL), f("gift", "Gift", "text", L), f("givenOn", "Date", "date", { ...RL, def: "today" }), f("notes", "Notes", "long")] },

  /* Library, hostel, transport, inventory */
  { key: "books", table: s.books, one: "Book", many: "Books", module: "library", read: ALL, write: LIB, title: (r) => r.title, search: ["title", "author", "isbn"], order: [{ by: "title" }],
    fields: [f("title", "Title", "text", RL), f("author", "Author", "text", L), f("isbn", "ISBN", "text"), ref("categoryId", "Category", "bookCategories", { list: true, filter: true }), f("publisher", "Publisher", "text"), f("shelf", "Shelf", "text", L), f("copies", "Copies owned", "int", { ...RL, def: 1, min: 0 }), f("price", "Price", "money", { min: 0, confidential: true })] },
  { key: "book-categories", table: s.bookCategories, one: "Book category", many: "Book categories", module: "library", read: LIB, write: LIB, title: (r) => r.name, search: ["name"], order: byName, fields: nameOnly },
  { key: "hostels", table: s.hostels, one: "Hostel", many: "Hostels", module: "hostel", read: HOSTEL, write: HOSTEL, title: (r) => r.name, search: ["name"], order: byName,
    fields: [f("name", "Name", "text", RL), sel("kind", "For", { girls: "Girls", boys: "Boys", mixed: "Mixed" }, { ...RL, def: "mixed" }), ref("wardenId", "Warden", "staff", L), f("address", "Address", "text", L)] },
  { key: "hostel-rooms", table: s.hostelRooms, one: "Hostel room", many: "Hostel rooms", module: "hostel", read: HOSTEL, write: HOSTEL, title: (r) => r.name, search: ["name"], order: byName,
    fields: [ref("hostelId", "Hostel", "hostels", { ...RL, filter: true }), f("name", "Room", "text", RL), f("beds", "Beds", "int", { ...RL, def: 4, min: 1 }), f("cost", "Cost per term", "money", { list: true, min: 0 })] },
  { key: "hostel-allocations", table: s.hostelAllocations, one: "Hostel place", many: "Hostel places", module: "hostel", read: [...HOSTEL, ...FAMILY], write: HOSTEL, scope: "student", title: () => "Hostel place", search: [], order: [{ by: "fromDay", desc: true }],
    fields: [ref("studentId", "Student", "students", RL), ref("roomId", "Room", "hostelRooms", { ...RL, filter: true }), f("fromDay", "From", "date", { ...RL, def: "today" }), f("toDay", "Until", "date", { list: true, hint: "Leave empty while the student lives there" })] },
  { key: "vehicles", table: s.vehicles, one: "Vehicle", many: "Vehicles", module: "transport", read: [...FRONT, "driver"], write: FRONT, title: (r) => r.plate, search: ["plate", "driverName"], order: [{ by: "plate" }],
    fields: [f("plate", "Number plate", "text", RL), f("model", "Model", "text", L), f("seats", "Seats", "int", { ...RL, min: 1 }), f("driverName", "Driver", "text", L), f("driverPhone", "Driver's phone", "tel", L), f("licenseNo", "Driver's licence", "text"), ref("driverId", "Driver's login", "staff", { hint: "The staff member who shares where the bus is from their phone" })] },
  { key: "routes", table: s.routes, one: "Route", many: "Transport routes", module: "transport", read: [...FRONT, "teacher", "driver", ...FAMILY], write: FRONT, title: (r) => r.name, search: ["name", "stops"], order: byName,
    fields: [f("name", "Name", "text", RL), f("stops", "Stops", "long", { list: true, hint: "One per line" }), ref("vehicleId", "Vehicle", "vehicles", L), f("fare", "Fare per term", "money", { list: true, min: 0 })] },
  { key: "transport-allocations", table: s.transportAllocations, one: "Transport place", many: "Transport places", module: "transport", read: [...FRONT, "driver", ...FAMILY], write: FRONT, scope: "student", title: () => "Transport place", search: ["stop"], order: [{ by: "fromDay", desc: true }],
    fields: [ref("studentId", "Student", "students", RL), ref("routeId", "Route", "routes", { ...RL, filter: true }), f("stop", "Pick-up point", "text", L), f("fromDay", "From", "date", { ...RL, def: "today" }), f("toDay", "Until", "date", L)] },
  { key: "inventory", table: s.assets, one: "Item", many: "Inventory", module: "inventory", read: [...MONEY, "receptionist"], write: [...MONEY, "receptionist"], title: (r) => r.name, search: ["name", "category", "location"], order: byName,
    fields: [f("name", "Item", "text", RL), f("category", "Category", "text", L), f("quantity", "Quantity", "int", { ...RL, def: 1, min: 0 }), f("unitCost", "Unit cost", "money", { list: true, min: 0 }), f("location", "Location", "text", L), sel("condition", "Condition", { good: "Good", fair: "Fair", repair: "Needs repair", disposed: "Disposed" }, { ...RL, def: "good", filter: true }), f("boughtOn", "Bought on", "date"), f("supplier", "Supplier", "text")] },

  /* Front office and welfare */
  { key: "applications", table: s.applications, one: "Application", many: "Admission applications", module: "frontoffice", intro: "Applications from your school's public page arrive here.", read: FRONT, write: FRONT, title: full, search: ["firstName", "lastName", "parentName", "parentPhone"], order: [{ by: "createdAt", desc: true }],
    fields: [f("firstName", "First name", "text", R), f("lastName", "Last name", "text", R), sel("gender", "Gender", GENDER, L), f("birthDate", "Date of birth", "date"), ref("classId", "Class applied for", "classes", { list: true, filter: true }), f("parentName", "Parent's name", "text", RL), f("parentPhone", "Parent's phone", "tel", RL), f("parentEmail", "Parent's email", "email"), f("address", "Address", "text"), f("previousSchool", "Previous school", "text"), f("message", "Message", "long"), sel("status", "Status", { new: "New", interview: "Interview", admitted: "Admitted", rejected: "Rejected" }, { ...RL, def: "new", filter: true })] },
  { key: "enquiries", table: s.enquiries, one: "Enquiry", many: "Enquiries", module: "frontoffice", read: FRONT, write: FRONT, title: (r) => r.name, search: ["name", "phone", "message"], order: [{ by: "createdAt", desc: true }],
    fields: [f("name", "Name", "text", RL), f("phone", "Phone", "tel", L), f("email", "Email", "email"), ref("categoryId", "Category", "enquiryCategories", { list: true, filter: true }), f("message", "Message", "long", RL), sel("status", "Status", { new: "New", contacted: "Contacted", closed: "Closed" }, { ...RL, def: "new", filter: true }), f("followUpOn", "Follow up on", "date", L), f("notes", "Notes", "long")] },
  { key: "enquiry-categories", table: s.enquiryCategories, one: "Enquiry category", many: "Enquiry categories", module: "frontoffice", read: FRONT, write: FRONT, title: (r) => r.name, search: ["name"], order: byName, fields: nameOnly },
  { key: "visitors", table: s.visitors, one: "Visitor", many: "Visitor book", module: "frontoffice", read: FRONT, write: FRONT, title: (r) => r.name, search: ["name", "phone", "toSee"], order: [{ by: "day", desc: true }, { by: "timeIn", desc: true }],
    fields: [f("name", "Name", "text", RL), f("phone", "Phone", "tel", L), f("purpose", "Purpose", "text", RL), f("toSee", "Came to see", "text", L), f("day", "Date", "date", { ...RL, def: "today" }), f("timeIn", "Time in", "time", L), f("timeOut", "Time out", "time", L)] },
  { key: "complaints", table: s.complaints, one: "Complaint", many: "Complaints", module: "frontoffice", read: FRONT, write: FRONT, title: (r) => r.title, search: ["title", "raisedBy"], order: [{ by: "day", desc: true }],
    fields: [f("title", "Subject", "text", RL), f("raisedBy", "Raised by", "text", RL), f("phone", "Phone", "tel"), f("details", "Details", "long"), f("day", "Date", "date", { ...RL, def: "today" }), sel("status", "Status", { open: "Open", working: "Being handled", closed: "Closed" }, { ...RL, def: "open", filter: true }), f("resolution", "Outcome", "long")] },
  { key: "behaviour", table: s.behaviour, one: "Behaviour record", many: "Behaviour records", module: "welfare", read: [...TEACH, ...FAMILY], write: TEACH, scope: "student", title: (r) => r.title, search: ["title"], order: [{ by: "day", desc: true }],
    fields: [ref("studentId", "Student", "students", RL), sel("kind", "Type", { praise: "Praise", concern: "Concern", incident: "Incident" }, { ...RL, def: "concern", filter: true }), f("title", "Summary", "text", RL), f("details", "Details", "long"), f("day", "Date", "date", { ...RL, def: "today" }), f("action", "Action taken", "text", L)] },
  { key: "health", table: s.healthVisits, one: "Health visit", many: "Health records", module: "welfare", read: [...FRONT, "hostel_manager", ...FAMILY], write: [...FRONT, "hostel_manager"], scope: "student", title: (r) => r.complaint, search: ["complaint"], order: [{ by: "day", desc: true }],
    fields: [ref("studentId", "Student", "students", RL), f("day", "Date", "date", { ...RL, def: "today" }), f("complaint", "Complaint", "text", RL), f("treatment", "Treatment", "text", L), f("notes", "Notes", "long")] },

  /* Communication */
  { key: "notices", table: s.notices, one: "Notice", many: "Noticeboard", read: EVERYONE, write: FRONT, scope: "audience", title: (r) => r.title, search: ["title", "body"], order: [{ by: "publishOn", desc: true }],
    fields: [f("title", "Title", "text", RL), f("body", "Message", "long", R), sel("audience", "For", { everyone: "Everyone", staff: "Staff only", department: "One department", families: "Students and parents", public: "Everyone and the school's website" }, { ...RL, def: "everyone", filter: true }), ref("departmentId", "Department", "departments", { hint: "Only when the notice is for one department" }), f("publishOn", "Show from", "date", { ...RL, def: "today" }), f("fileId", "File", "file", { hint: "A picture here is shown with news on the school's website" })] },
  { key: "events", table: s.events, one: "Event", many: "Events", read: EVERYONE, write: FRONT, title: (r) => r.title, search: ["title"], order: [{ by: "startsOn", desc: true }],
    fields: [f("title", "Title", "text", RL), sel("kind", "Type", { event: "Event", holiday: "Holiday", exam: "Exam", meeting: "Meeting" }, { ...RL, def: "event", filter: true }), f("startsOn", "Starts", "date", RL), f("endsOn", "Ends", "date", L), f("location", "Place", "text", L), f("details", "Details", "long")] },
  { key: "media", table: s.media, one: "Media item", many: "Media gallery", intro: "Photos, files and video links shared with the school.", read: EVERYONE, write: [...TEACH, "receptionist"], title: (r) => r.title, search: ["title", "album"], order: [{ by: "createdAt", desc: true }],
    fields: [f("title", "Title", "text", RL), f("album", "Album", "text", L), f("fileId", "File", "file", L), f("url", "Video or web link", "url"), f("onSite", "Show this photo on the school's website", "bool", { list: true })] },
  { key: "certificates", table: s.certificates, one: "Certificate design", many: "Certificates", intro: "Write the wording once, then print it for any student.", read: FRONT, write: MGMT, title: (r) => r.name, search: ["name"], order: byName,
    links: (r) => [{ label: "Print for a student", href: `/app/certificates/${r.id}/print` }],
    fields: [f("name", "Name", "text", RL), f("heading", "Heading", "text", RL), f("body", "Wording", "long", { required: true, hint: "Use {name}, {class}, {admission_no}, {school}, {date}, {session}, {born}, {joined}" }), sel("template", "Design", ALL_CERTS, { ...RL, def: "classic" }), sel("color", "Colour", Object.fromEntries(Object.entries(PAPER_COLORS).map(([k, v]) => [k, v.label])), { ...R, def: "green" }), f("signatory", "Signed by", "text", L), f("signatory2", "Second signature", "text")] },
];
export const RESOURCES: Record<string, Resource> = Object.fromEntries(list.map((r) => [r.key, r]));

export const TONE: Record<string, string> = {
  active: "good", approved: "good", admitted: "good", settled: "good", closed: "good", taught: "good", praise: "good", good: "good", present: "good", paid: "good", answered: "good",
  pending: "warn", waiting: "warn", new: "warn", open: "warn", interview: "warn", working: "warn", late: "warn", fair: "warn", planned: "warn", contacted: "warn", partial: "warn", overpaid: "warn", grace: "warn", concern: "warn",
  submitted: "warn", payment_pending: "info", draft: "mute",
  trial: "info", alumni: "info", excused: "info", left: "mute", cancelled: "mute", disposed: "mute",
  rejected: "bad", failed: "bad", incident: "bad", repair: "bad", absent: "bad", expired: "bad", suspended: "bad", unpaid: "bad", overdue: "bad",
};
