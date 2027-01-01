import {
  pgTable, uuid, text, integer, boolean, date, time, timestamp, numeric, jsonb, doublePrecision,
  uniqueIndex, index, check, customType, type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { TaxYears } from "../lib/paye";
import type { Discount, FeeRules } from "../lib/discounts";
import type { LegPoint, OpenLeg } from "../lib/bus-learn";

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });
const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* ------------------------------------------------------------------ platform */

export const platformSettings = pgTable("platform_settings", {
  id: integer("id").primaryKey().default(1),
  name: text("name").notNull().default("SchoolDesk"),
  currency: text("currency").notNull().default("USD"),
  trialDays: integer("trial_days").notNull().default(30),
  graceDays: integer("grace_days").notNull().default(5),
  supportEmail: text("support_email"),
  supportPhone: text("support_phone"),
  paymentInstructions: text("payment_instructions"),
  signupsOpen: boolean("signups_open").notNull().default(true),
  designPrices: jsonb("design_prices").$type<{ prices?: Record<string, number>; pack?: number; stamp?: number; sms?: Record<string, number> }>().notNull().default({}), // lib/papers.ts designPrices
  payrollTax: jsonb("payroll_tax").$type<TaxYears>().notNull().default({}), // the owner's corrections to PAYE, NAPSA and NHIMA rates, by year: lib/paye.ts rulesFor
  ai: jsonb("ai").$type<{ model?: string; limit?: number }>().notNull().default({}), // the AI model all schools use, and each school's monthly allowance in US dollars: lib/ai.ts
});

export const plans = pgTable("plans", {
  id: id(),
  name: text("name").notNull(),
  description: text("description"),
  monthlyPrice: money("monthly_price").notNull(),
  termPrice: money("term_price").notNull(),
  yearlyPrice: money("yearly_price").notNull(),
  studentLimit: integer("student_limit"),
  modules: jsonb("modules").$type<string[]>().notNull().default([]),
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const schools = pgTable("schools", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  email: text("email").notNull(),
  phone: text("phone"),
  address: text("address"),
  city: text("city"),
  country: text("country"),
  motto: text("motto"),
  about: text("about"),
  website: text("website"),
  domain: text("domain").unique(), // the school's own address for its website, without "www.": lib/domain.ts
  domainOkAt: timestamp("domain_ok_at", { withTimezone: true }), // when the website was last seen answering there
  logoId: uuid("logo_id"),
  currency: text("currency").notNull().default("USD"),
  timezone: text("timezone").notNull().default("UTC"),
  lang: text("lang").notNull().default("en"),
  admissionsOpen: boolean("admissions_open").notNull().default(true),
  reportStyle: jsonb("report_style").$type<{ template?: string; color?: string; parts?: Record<string, boolean>; markLook?: string; markSize?: string }>().notNull().default({}), // how report cards look: lib/papers.ts
  sms: jsonb("sms").$type<Record<string, unknown>>().notNull().default({}), // messages that go out by themselves: lib/sms.ts smsAuto
  stamp: jsonb("stamp").$type<Record<string, unknown>>().notNull().default({}), // the date stamp: lib/stamp.ts
  feeRules: jsonb("fee_rules").$type<FeeRules>().notNull().default({}), // sibling discounts: lib/discounts.ts feeRules
  remindersAt: timestamp("reminders_at", { withTimezone: true }), // when payment plan reminders were last looked for: lib/plans.ts
  payrollTax: text("payroll_tax").notNull().default("auto"), // auto | on | off: whether payslips take off PAYE, NAPSA and NHIMA, lib/paye.ts taxOn
  aiLimit: numeric("ai_limit", { precision: 10, scale: 2, mode: "number" }), // this school's monthly AI allowance in US dollars, when the owner set one; else the platform's: lib/ai.ts
  site: jsonb("site").$type<Record<string, unknown>>().notNull().default({}), // the school's own website: lib/site.ts
  emailParents: boolean("email_parents").notNull().default(true), // news about their children
  lat: doublePrecision("lat"), lng: doublePrecision("lng"), // where the school is on the map: the morning bus ends there, the afternoon one starts there
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }).notNull(),
  paidUntil: timestamp("paid_until", { withTimezone: true }),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendReason: text("suspend_reason"),
  ownerNotes: text("owner_notes"),
  createdAt: createdAt(),
});

const schoolId = () => uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" });
const base = () => ({ id: id(), schoolId: schoolId(), createdAt: createdAt() });
const bySchool = (name: string) => (t: { schoolId: AnyPgColumn }) => [index(`${name}_school_idx`).on(t.schoolId)];

export const rentPayments = pgTable("rent_payments", {
  ...base(),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }),
  planName: text("plan_name").notNull(),
  cycle: text("cycle").notNull(), // monthly | term | yearly
  amount: money("amount").notNull(),
  currency: text("currency").notNull(),
  method: text("method"),
  reference: text("reference"),
  proofId: uuid("proof_id"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  note: text("note"),
  periodStart: timestamp("period_start", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, bySchool("rent_payments"));

export const platformNotices = pgTable("platform_notices", {
  id: id(), title: text("title").notNull(), body: text("body").notNull(),
  activeUntil: date("active_until"), createdAt: createdAt(),
});

export const tickets = pgTable("tickets", {
  ...base(),
  userId: uuid("user_id"),
  subject: text("subject").notNull(),
  status: text("status").notNull().default("open"), // open | answered | closed
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, bySchool("tickets"));

export const ticketReplies = pgTable("ticket_replies", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  fromPlatform: boolean("from_platform").notNull().default(false),
  authorName: text("author_name").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------- users and files */

export const users = pgTable("users", {
  id: id(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }), // null = platform owner
  login: text("login").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("users_school_login_uq").on(t.schoolId, t.login),
  uniqueIndex("users_owner_login_uq").on(t.login).where(sql`school_id is null`),
  index("users_login_idx").on(t.login),
]);

export const userSessions = pgTable("user_sessions", {
  id: text("id").primaryKey(), // sha256 of the cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  supportBy: uuid("support_by").references(() => users.id, { onDelete: "cascade" }), // owner signed in for support
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** A Google or Facebook account that can open a login. "subject" is that service's own id for the person. */
export const userIdentities = pgTable("user_identities", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // google | facebook
  subject: text("subject").notNull(),
  email: text("email"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("user_identities_subject_uq").on(t.provider, t.subject), uniqueIndex("user_identities_user_uq").on(t.userId, t.provider)]);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const files = pgTable("files", {
  id: id(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  // school: any signed-in user of the school, staff: staff only, platform: staff and the platform owner, public: anyone
  access: text("access").notNull().default("school"),
  uploadedBy: uuid("uploaded_by"),
  createdAt: createdAt(),
}, (t) => [index("files_school_idx").on(t.schoolId)]);

export const auditLog = pgTable("audit_log", {
  id: id(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  userId: uuid("user_id"),
  userName: text("user_name"),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: createdAt(),
}, (t) => [index("audit_school_idx").on(t.schoolId, t.createdAt)]);

/* ------------------------------------------------------------------- academics */

export const years = pgTable("years", {
  ...base(), name: text("name").notNull(),
  startsOn: date("starts_on").notNull(), endsOn: date("ends_on").notNull(),
  isCurrent: boolean("is_current").notNull().default(false),
}, bySchool("years"));

export const terms = pgTable("terms", {
  ...base(),
  yearId: uuid("year_id").notNull().references(() => years.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  startsOn: date("starts_on").notNull(), endsOn: date("ends_on").notNull(),
  isCurrent: boolean("is_current").notNull().default(false),
}, bySchool("terms"));

export const departments = pgTable("departments", {
  ...base(), name: text("name").notNull(), description: text("description"),
  headId: uuid("head_id").references((): AnyPgColumn => staff.id, { onDelete: "set null" }),
}, bySchool("departments"));

/** Job titles. A position without a department can be used in all of them. */
export const positions = pgTable("positions", {
  ...base(), name: text("name").notNull(), description: text("description"),
  departmentId: uuid("department_id").references(() => departments.id),
}, bySchool("positions"));

export const staff = pgTable("staff", {
  ...base(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  staffNo: text("staff_no").notNull(),
  firstName: text("first_name").notNull(), lastName: text("last_name").notNull(),
  role: text("role").notNull(),
  // Kept while someone works there, so nobody loses their place by accident
  departmentId: uuid("department_id").references(() => departments.id),
  positionId: uuid("position_id").references(() => positions.id),
  gender: text("gender"), birthDate: date("birth_date"),
  phone: text("phone"), email: text("email"), address: text("address"),
  qualification: text("qualification"),
  joinedOn: date("joined_on"),
  basicSalary: money("basic_salary").notNull().default(0),
  allowances: money("allowances").notNull().default(0),
  deductions: money("deductions").notNull().default(0),
  bankName: text("bank_name"), bankAccount: text("bank_account"),
  momoNumber: text("momo_number"), // where salary can be sent by mobile money, written +260971234567: lib/wallet.ts
  nrc: text("nrc"), tpin: text("tpin"), napsaNo: text("napsa_no"), nhimaNo: text("nhima_no"), // for the monthly returns to ZRA, NAPSA and NHIMA
  paysPaye: boolean("pays_paye").notNull().default(true), paysNapsa: boolean("pays_napsa").notNull().default(true), paysNhima: boolean("pays_nhima").notNull().default(true),
  photoId: uuid("photo_id"),
  status: text("status").notNull().default("active"), // active | left
}, (t) => [uniqueIndex("staff_no_uq").on(t.schoolId, t.staffNo)]);

export const classes = pgTable("classes", {
  ...base(), name: text("name").notNull(), level: integer("level").notNull().default(1),
  teacherId: uuid("teacher_id").references(() => staff.id, { onDelete: "set null" }),
}, bySchool("classes"));

export const sections = pgTable("sections", {
  ...base(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  name: text("name").notNull(), capacity: integer("capacity"),
  teacherId: uuid("teacher_id").references(() => staff.id, { onDelete: "set null" }),
}, bySchool("sections"));

export const subjects = pgTable("subjects", {
  ...base(), name: text("name").notNull(), code: text("code"), kind: text("kind").notNull().default("core"),
}, bySchool("subjects"));

export const classSubjects = pgTable("class_subjects", {
  ...base(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
}, (t) => [uniqueIndex("class_subject_uq").on(t.classId, t.subjectId)]);

export const parents = pgTable("parents", {
  ...base(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(), relation: text("relation").notNull().default("parent"),
  phone: text("phone"), email: text("email"), occupation: text("occupation"), address: text("address"),
  emailOff: boolean("email_off").notNull().default(false), emailToken: uuid("email_token").notNull().defaultRandom(), // the token is the secret part of the "stop these emails" link
}, bySchool("parents"));

export const studentCategories = pgTable("student_categories", {
  ...base(), name: text("name").notNull(), description: text("description"),
}, bySchool("student_categories"));

export const students = pgTable("students", {
  ...base(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  admissionNo: text("admission_no").notNull(),
  firstName: text("first_name").notNull(), lastName: text("last_name").notNull(),
  gender: text("gender"), birthDate: date("birth_date"),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "no action" }),
  sectionId: uuid("section_id").references(() => sections.id, { onDelete: "set null" }),
  rollNo: text("roll_no"),
  parentId: uuid("parent_id").references(() => parents.id, { onDelete: "set null" }),
  categoryId: uuid("category_id").references(() => studentCategories.id, { onDelete: "set null" }),
  house: text("house"), phone: text("phone"), email: text("email"), address: text("address"),
  nationality: text("nationality"), religion: text("religion"), bloodGroup: text("blood_group"),
  medicalNotes: text("medical_notes"), previousSchool: text("previous_school"),
  admittedOn: date("admitted_on"),
  photoId: uuid("photo_id"),
  status: text("status").notNull().default("active"), // active | alumni | left
  graduationYear: integer("graduation_year"), occupation: text("occupation"),
}, (t) => [uniqueIndex("student_no_uq").on(t.schoolId, t.admissionNo), index("students_class_idx").on(t.classId)]);

const studentRef = () => uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" });
/** For history that must not vanish with the student. "no action" is checked at the end of the statement, so a whole school can still be deleted. */
const studentKept = () => uuid("student_id").notNull().references(() => students.id, { onDelete: "no action" });

export const promotions = pgTable("promotions", {
  ...base(), studentId: studentRef(),
  yearName: text("year_name").notNull(), fromClass: text("from_class").notNull(), toClass: text("to_class").notNull(),
  outcome: text("outcome").notNull(), // promoted | repeated | graduated
}, bySchool("promotions"));

export const timetable = pgTable("timetable", {
  ...base(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  sectionId: uuid("section_id").references(() => sections.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
  day: integer("day").notNull(), startsAt: time("starts_at").notNull(), endsAt: time("ends_at").notNull(),
  room: text("room"),
}, bySchool("timetable"));

export const attendance = pgTable("attendance", {
  ...base(), studentId: studentKept(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "no action" }),
  day: date("day").notNull(), status: text("status").notNull(), note: text("note"),
}, (t) => [uniqueIndex("attendance_uq").on(t.studentId, t.day), index("attendance_day_idx").on(t.schoolId, t.day)]);

export const staffAttendance = pgTable("staff_attendance", {
  ...base(), staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  day: date("day").notNull(), status: text("status").notNull(), note: text("note"),
}, (t) => [uniqueIndex("staff_attendance_uq").on(t.staffId, t.day)]);

const learning = () => ({
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
  staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
  title: text("title").notNull(),
});

export const syllabi = pgTable("syllabi", {
  ...base(), ...learning(), content: text("content"), fileId: uuid("file_id"),
}, bySchool("syllabi"));
export const lessonPlans = pgTable("lesson_plans", {
  ...base(), ...learning(), day: date("day").notNull(), objectives: text("objectives"), activities: text("activities"),
  status: text("status").notNull().default("planned"),
}, bySchool("lesson_plans"));
export const materials = pgTable("materials", {
  ...base(), ...learning(), description: text("description"), url: text("url"), fileId: uuid("file_id"),
}, bySchool("materials"));
export const liveClasses = pgTable("live_classes", {
  ...base(), ...learning(), day: date("day").notNull(), startsAt: time("starts_at").notNull(), url: text("url").notNull(),
}, bySchool("live_classes"));
export const assignments = pgTable("assignments", {
  ...base(), ...learning(), instructions: text("instructions"), dueOn: date("due_on").notNull(),
  maxMarks: integer("max_marks").notNull().default(20), fileId: uuid("file_id"),
}, bySchool("assignments"));
export const submissions = pgTable("submissions", {
  ...base(), studentId: studentRef(),
  assignmentId: uuid("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
  body: text("body"), fileId: uuid("file_id"), marks: money("marks"), feedback: text("feedback"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("submission_uq").on(t.assignmentId, t.studentId)]);

/* ----------------------------------------------------------------------- exams */

export const gradeScales = pgTable("grade_scales", {
  ...base(), name: text("name").notNull(), minPercent: integer("min_percent").notNull(),
  points: integer("points"), remark: text("remark"),
}, bySchool("grade_scales"));
export const exams = pgTable("exams", {
  ...base(), termId: uuid("term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
  name: text("name").notNull(), startsOn: date("starts_on"), endsOn: date("ends_on"),
  weight: integer("weight").notNull().default(100),
  published: boolean("published").notNull().default(false),
}, bySchool("exams"));
export const examSchedule = pgTable("exam_schedule", {
  ...base(), examId: uuid("exam_id").notNull().references(() => exams.id, { onDelete: "cascade" }),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  day: date("day").notNull(), startsAt: time("starts_at"), endsAt: time("ends_at"), room: text("room"),
}, bySchool("exam_schedule"));
export const marks = pgTable("marks", {
  ...base(), studentId: studentKept(),
  examId: uuid("exam_id").notNull().references(() => exams.id, { onDelete: "no action" }),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "no action" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "no action" }),
  score: money("score").notNull(), maxScore: money("max_score").notNull().default(100), remark: text("remark"),
}, (t) => [uniqueIndex("marks_uq").on(t.examId, t.studentId, t.subjectId)]);
export const reportComments = pgTable("report_comments", {
  ...base(), studentId: studentRef(),
  termId: uuid("term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
  teacherComment: text("teacher_comment"), headComment: text("head_comment"),
}, (t) => [uniqueIndex("report_comment_uq").on(t.studentId, t.termId)]);

export const quizzes = pgTable("quizzes", {
  ...base(), ...learning(), minutes: integer("minutes").notNull().default(30),
  opensOn: date("opens_on").notNull(), closesOn: date("closes_on").notNull(),
  published: boolean("published").notNull().default(false),
  // The camera stays on while students write, and photos are kept for the teacher
  camera: boolean("camera").notNull().default(false),
}, bySchool("quizzes"));
export const questions = pgTable("questions", {
  ...base(), quizId: uuid("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }),
  // choice: picks one of the options and marks itself; written: typed, and the teacher marks it (answer is -1)
  kind: text("kind").notNull().default("choice"),
  prompt: text("prompt").notNull(), options: jsonb("options").$type<string[]>().notNull(),
  answer: integer("answer").notNull(), points: integer("points").notNull().default(1),
  guide: text("guide"), // what a good written answer says, for the teacher only
}, (t) => [index("questions_quiz_idx").on(t.quizId)]);
export const quizAttempts = pgTable("quiz_attempts", {
  ...base(), studentId: studentRef(),
  quizId: uuid("quiz_id").notNull().references(() => quizzes.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  answers: jsonb("answers").$type<Record<string, number>>().notNull().default({}),
  score: integer("score"), maxScore: integer("max_score"),
  // Written answers and the teacher's marks for them, by question id. score = choiceScore + the marks.
  written: jsonb("written").$type<Record<string, string>>().notNull().default({}),
  marks: jsonb("marks").$type<Record<string, number>>().notNull().default({}),
  choiceScore: integer("choice_score"),
  markedAt: timestamp("marked_at", { withTimezone: true }), // set once every written answer has a mark
  // What happened while writing: leaving the exam page, the camera going off, opening the exam again
  events: jsonb("events").$type<ExamEvent[]>().notNull().default([]),
  awayCount: integer("away_count").notNull().default(0), awaySeconds: integer("away_seconds").notNull().default(0),
}, (t) => [uniqueIndex("quiz_attempt_uq").on(t.quizId, t.studentId)]);
export type ExamEvent = { at: string; kind: "away" | "camera-off" | "opened" | "no-camera"; seconds?: number };
// Camera photos taken during an exam. The pictures are files that only staff (and the student) can open.
export const examPhotos = pgTable("exam_photos", {
  ...base(), attemptId: uuid("attempt_id").notNull().references(() => quizAttempts.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").notNull(), takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
  reason: text("reason").notNull().default("timer"), // start, timer, back (after leaving the page)
}, (t) => [index("exam_photos_attempt_idx").on(t.attemptId), index("exam_photos_school_idx").on(t.schoolId, t.takenAt)]);

/* --------------------------------------------------------------------- finance */

export const feeTypes = pgTable("fee_types", {
  ...base(), name: text("name").notNull(), description: text("description"),
  category: text("category").notNull().default("fees"), // what kind of charge it is: lib/charges.ts
}, bySchool("fee_types"));
export const feeStructures = pgTable("fee_structures", {
  ...base(), termId: uuid("term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  feeTypeId: uuid("fee_type_id").notNull().references(() => feeTypes.id, { onDelete: "cascade" }),
  amount: money("amount").notNull(),
}, (t) => [uniqueIndex("fee_structure_uq").on(t.termId, t.classId, t.feeTypeId)]);
export const invoices = pgTable("invoices", {
  ...base(), studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "no action" }),
  number: text("number").notNull(), title: text("title").notNull(),
  termId: uuid("term_id").references(() => terms.id, { onDelete: "set null" }),
  issuedOn: date("issued_on").notNull(), dueOn: date("due_on").notNull(),
  discount: money("discount").notNull().default(0), total: money("total").notNull(), // after discount
  discounts: jsonb("discounts").$type<Discount[]>().notNull().default([]), // what the discount is made of: bursaries, sibling, typed in; older invoices have none
  paid: money("paid").notNull().default(0),
  cancelled: boolean("cancelled").notNull().default(false),
}, (t) => [uniqueIndex("invoice_no_uq").on(t.schoolId, t.number), index("invoice_student_idx").on(t.studentId)]);
/** A student's standing discount: a bursary, scholarship or staff child's place. Applied to invoices when they are made. */
export const bursaries = pgTable("bursaries", {
  ...base(), studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  name: text("name").notNull(), sponsor: text("sponsor"),
  kind: text("kind").notNull().default("percent"), // percent | amount (each term)
  value: money("value").notNull(), covers: text("covers").notNull().default("fees"), // fees | all
  fromDay: date("from_day").notNull(), untilDay: date("until_day"), note: text("note"),
}, (t) => [index("bursaries_student_idx").on(t.studentId), index("bursaries_school_idx").on(t.schoolId)]);
/** An invoice paid in parts. paidBefore is what was already paid when the plan was made; later payments pay the parts in order. */
export const paymentPlans = pgTable("payment_plans", {
  ...base(), invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  paidBefore: money("paid_before").notNull().default(0), note: text("note"), madeBy: text("made_by"),
  dueBefore: date("due_before"), // the invoice's own due date, given back if the plan ends
}, (t) => [uniqueIndex("payment_plan_uq").on(t.invoiceId), index("payment_plans_school_idx").on(t.schoolId)]);
export const planParts = pgTable("plan_parts", {
  id: id(), schoolId: schoolId(), planId: uuid("plan_id").notNull().references(() => paymentPlans.id, { onDelete: "cascade" }),
  n: integer("n").notNull(), dueOn: date("due_on").notNull(), amount: money("amount").notNull(),
  toldBefore: date("told_before"), toldLate: date("told_late"), // when the family was reminded, so it happens once
}, (t) => [uniqueIndex("plan_part_uq").on(t.planId, t.n), index("plan_parts_due_idx").on(t.schoolId, t.dueOn)]);
export const invoiceItems = pgTable("invoice_items", {
  id: id(), invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  label: text("label").notNull(), amount: money("amount").notNull(),
  category: text("category").notNull().default("fees"), // what kind of charge the line is: lib/charges.ts
}, (t) => [index("invoice_items_idx").on(t.invoiceId)]);
export const payments = pgTable("payments", {
  ...base(), invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "no action" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "no action" }),
  number: text("number").notNull(), amount: money("amount").notNull(), method: text("method").notNull(),
  reference: text("reference"), paidOn: date("paid_on").notNull(), receivedBy: text("received_by"),
  voided: boolean("voided").notNull().default(false), voidReason: text("void_reason"),
  // The part of this payment that was more than the invoice still owed when it arrived (all of it on a cancelled invoice).
  // It happens when two online payments for one invoice both go through. The school refunds it or keeps it as credit.
  excess: money("excess").notNull().default(0),
  refunded: money("refunded").notNull().default(0), // what was paid back of it, by the refunds not cancelled; refunds take the excess first
}, (t) => [uniqueIndex("payment_no_uq").on(t.schoolId, t.number), index("payments_day_idx").on(t.schoolId, t.paidOn)]);
export const counters = pgTable("counters", {
  schoolId: schoolId(), name: text("name").notNull(), value: integer("value").notNull().default(0),
}, (t) => [uniqueIndex("counters_uq").on(t.schoolId, t.name)]);
export const expenseCategories = pgTable("expense_categories", { ...base(), name: text("name").notNull() }, bySchool("expense_categories"));
export const expenses = pgTable("expenses", {
  ...base(), categoryId: uuid("category_id").references(() => expenseCategories.id, { onDelete: "set null" }),
  title: text("title").notNull(), amount: money("amount").notNull(), spentOn: date("spent_on").notNull(),
  method: text("method"), reference: text("reference"), fileId: uuid("file_id"), notes: text("notes"),
  // Approval and payment are separate steps: lib/approvals.ts. Only a paid expense is money out. Expenses from before were recorded as already paid.
  status: text("status").notNull().default("draft"), // draft | submitted | pending | approved | rejected | payment_pending | paid | cancelled
  level: integer("level"), // who must approve it, worked out from the amount when it is sent: 1 accountant, 2 administrator, 3 proprietor
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  supplierId: uuid("supplier_id").references((): AnyPgColumn => suppliers.id, { onDelete: "set null" }),
  purchaseId: uuid("purchase_id").references((): AnyPgColumn => purchaseRequests.id, { onDelete: "set null" }), // the purchase request it came from
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }), requestedName: text("requested_name"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }), decidedAt: timestamp("decided_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }), paidBy: text("paid_by"), // who recorded the payment, and when
  reversalOf: uuid("reversal_of").references((): AnyPgColumn => expenses.id, { onDelete: "no action" }), // a correction: the same amount, taken back
  reason: text("reason"), // why it was cancelled or reversed
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [...bySchool("expenses")(t), index("expenses_status_idx").on(t.schoolId, t.status), index("expenses_day_idx").on(t.schoolId, t.spentOn),
  uniqueIndex("expenses_reversal_uq").on(t.reversalOf), check("expenses_amount_ck", sql`${t.amount} >= 0 or ${t.reversalOf} is not null`)]);
export const otherIncome = pgTable("other_income", {
  ...base(), title: text("title").notNull(), amount: money("amount").notNull(), receivedOn: date("received_on").notNull(),
  source: text("source"), reference: text("reference"), notes: text("notes"),
}, bySchool("other_income"));

/* ---------------------------------------------------- the platform's commission */

/** What the platform owner earns on payments schools receive, set by the owner. One with no school applies to every school that has none of its own.
    A change starts a new agreement and ends the one before, so every commission record keeps the terms it was made with. See lib/commission.ts. */
export const commissionAgreements = pgTable("commission_agreements", {
  id: id(), createdAt: createdAt(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }), // null = every school without its own
  model: text("model").notNull(), // percent | fixed | both (a percentage plus a fixed amount)
  percent: numeric("percent", { precision: 7, scale: 4, mode: "number" }).notNull().default(0), // 1.25 = 1.25%
  fixed: money("fixed").notNull().default(0), minimum: money("minimum"), maximum: money("maximum"), // per payment
  currency: text("currency").notNull(), // of the fixed, smallest and largest amounts
  types: jsonb("types").$type<string[]>().notNull(), // the kinds of charge it covers: lib/charges.ts
  includeManual: boolean("include_manual").notNull().default(false), // also payments the school recorded by hand (cash, bank, codes parents reported)
  startsOn: date("starts_on").notNull(), endsOn: date("ends_on"), // both days included; no end = until changed
  note: text("note"), createdBy: text("created_by"),
}, (t) => [index("commission_agreements_school_idx").on(t.schoolId, t.startsOn)]);

/** One record for each payment that earns the platform a commission, made in the same moment as the receipt.
    The school's money is never here: it went to the school. This only says what the school owes the platform for it. */
export const platformCommissions = pgTable("platform_commissions", {
  id: id(), createdAt: createdAt(), schoolId: schoolId(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "no action" }), // the receipt; one record each, never two
  momoPaymentId: uuid("momo_payment_id"), invoiceId: uuid("invoice_id").notNull(),
  paidOn: date("paid_on").notNull(), currency: text("currency").notNull(),
  online: boolean("online").notNull(), channel: text("channel").notNull(), // lenco | bila | mtn | airtel | mpesa | stripe | flutterwave, or by hand: reported | cash | bank | mobile | card | cheque
  gross: money("gross").notNull(), excess: money("excess").notNull().default(0), // what was paid, and the part beyond what the invoice owed
  providerFee: money("provider_fee").notNull().default(0), feePaidBy: text("fee_paid_by"), // payer | school | null when the service didn't say
  base: money("base").notNull(), commission: money("commission").notNull(), schoolNet: money("school_net").notNull(), // base: the part the agreement covers
  agreementId: uuid("agreement_id").references(() => commissionAgreements.id, { onDelete: "set null" }),
  rule: jsonb("rule").$type<Record<string, unknown> | null>(), // the terms as they were, kept even if the agreement changes
  categories: jsonb("categories").$type<{ type: string; amount: number; base: number; commission: number; refunded?: number }[]>().notNull(), // refunded: the commission given back on that kind, for refunds
  test: boolean("test").notNull().default(false), // a test key or sandbox: no real money, so nothing is owed
  status: text("status").notNull().default("owed"), // owed | settled | reversed
  collected: money("collected").notNull().default(0), // the part Bila already kept for the platform as the parent paid: a statement bills only the rest
  // Money paid back to the payer (refunds), and the part of the commission given back for it. Earned = commission - commissionRefunded.
  refunded: money("refunded").notNull().default(0), commissionRefunded: money("commission_refunded").notNull().default(0),
  reversedAt: timestamp("reversed_at", { withTimezone: true }), reverseReason: text("reverse_reason"),
  source: text("source").notNull().default("live"), // live: made with the receipt; backfill: worked out later for an older receipt
  note: text("note"),
  // Monthly statements: the first statement that billed it, and what has been billed for it so far (earned, as it stood then). A later change shows as an adjustment.
  statementId: uuid("statement_id").references(() => commissionStatements.id, { onDelete: "set null" }), billed: money("billed").notNull().default(0),
  settledAt: timestamp("settled_at", { withTimezone: true }),
}, (t) => [uniqueIndex("platform_commissions_payment_uq").on(t.paymentId), index("platform_commissions_school_idx").on(t.schoolId, t.paidOn), index("platform_commissions_day_idx").on(t.paidOn), index("platform_commissions_statement_idx").on(t.statementId)]);

/* -------------------------------------------------------------------------- hr */

const staffRef = () => uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" });
export const loans = pgTable("loans", {
  ...base(), staffId: staffRef(), amount: money("amount").notNull(),
  monthlyRepayment: money("monthly_repayment").notNull(), issuedOn: date("issued_on").notNull(),
  reason: text("reason"), repaid: money("repaid").notNull().default(0),
  status: text("status").notNull().default("active"), // active | settled | cancelled
}, bySchool("loans"));
export const payslips = pgTable("payslips", {
  ...base(), staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "no action" }), month: text("month").notNull(), // YYYY-MM
  basic: money("basic").notNull(), allowances: money("allowances").notNull(),
  deductions: money("deductions").notNull(), loanRepayment: money("loan_repayment").notNull().default(0),
  // Taken off for ZRA, NAPSA and NHIMA; the school's own NAPSA and NHIMA share is paid on top and is not taken from the worker
  paye: money("paye").notNull().default(0), napsa: money("napsa").notNull().default(0), nhima: money("nhima").notNull().default(0),
  napsaEmployer: money("napsa_employer").notNull().default(0), nhimaEmployer: money("nhima_employer").notNull().default(0),
  loanId: uuid("loan_id").references(() => loans.id, { onDelete: "set null" }),
  net: money("net").notNull(), paidOn: date("paid_on"), method: text("method"),
}, (t) => [uniqueIndex("payslip_uq").on(t.staffId, t.month)]);
export const leaves = pgTable("leaves", {
  ...base(), staffId: staffRef(), kind: text("kind").notNull(), fromDay: date("from_day").notNull(), toDay: date("to_day").notNull(),
  reason: text("reason"), status: text("status").notNull().default("pending"), decision: text("decision"),
}, bySchool("leaves"));
export const awards = pgTable("awards", {
  ...base(), title: text("title").notNull(), recipient: text("recipient").notNull(), gift: text("gift"),
  givenOn: date("given_on").notNull(), notes: text("notes"),
}, bySchool("awards"));

/* ------------------------------------------------- library, hostel, transport */

export const bookCategories = pgTable("book_categories", { ...base(), name: text("name").notNull() }, bySchool("book_categories"));
export const books = pgTable("books", {
  ...base(), title: text("title").notNull(), author: text("author"), isbn: text("isbn"),
  categoryId: uuid("category_id").references(() => bookCategories.id, { onDelete: "set null" }),
  publisher: text("publisher"), shelf: text("shelf"), copies: integer("copies").notNull().default(1), price: money("price"),
}, bySchool("books"));
export const bookLoans = pgTable("book_loans", {
  ...base(), bookId: uuid("book_id").notNull().references(() => books.id, { onDelete: "no action" }),
  studentId: uuid("student_id").references(() => students.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").references(() => staff.id, { onDelete: "cascade" }),
  issuedOn: date("issued_on").notNull(), dueOn: date("due_on").notNull(), returnedOn: date("returned_on"),
  fine: money("fine").notNull().default(0),
}, bySchool("book_loans"));
export const hostels = pgTable("hostels", {
  ...base(), name: text("name").notNull(), kind: text("kind").notNull().default("mixed"),
  wardenId: uuid("warden_id").references(() => staff.id, { onDelete: "set null" }), address: text("address"),
}, bySchool("hostels"));
export const hostelRooms = pgTable("hostel_rooms", {
  ...base(), hostelId: uuid("hostel_id").notNull().references(() => hostels.id, { onDelete: "cascade" }),
  name: text("name").notNull(), beds: integer("beds").notNull(), cost: money("cost"),
}, bySchool("hostel_rooms"));
export const hostelAllocations = pgTable("hostel_allocations", {
  ...base(), studentId: studentRef(),
  roomId: uuid("room_id").notNull().references(() => hostelRooms.id, { onDelete: "cascade" }),
  fromDay: date("from_day").notNull(), toDay: date("to_day"),
}, bySchool("hostel_allocations"));
export const vehicles = pgTable("vehicles", {
  ...base(), plate: text("plate").notNull(), model: text("model"), seats: integer("seats").notNull(),
  driverName: text("driver_name"), driverPhone: text("driver_phone"), licenseNo: text("license_no"),
  driverId: uuid("driver_id").references(() => staff.id, { onDelete: "set null" }), // the driver's login, who shares where the bus is
  tracker: text("tracker"), // the GPS tracker in the bus: a box's IMEI (through the tracker relay), or a code made for the Traccar Client app. lib/tracker.ts
  seenLat: doublePrecision("seen_lat"), seenLng: doublePrecision("seen_lng"), seenSpeed: doublePrecision("seen_speed"), seenAccuracy: doublePrecision("seen_accuracy"),
  seenAt: timestamp("seen_at", { withTimezone: true }), // the tracker's last position, on a trip or parked
}, (t) => [index("vehicles_school_idx").on(t.schoolId), uniqueIndex("vehicles_tracker_uq").on(t.tracker)]);
export const routes = pgTable("routes", {
  ...base(), name: text("name").notNull(), stops: text("stops"), fare: money("fare"),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  startLat: doublePrecision("start_lat"), startLng: doublePrecision("start_lng"), // where the driver last started this route: lib/bus-plan.ts
}, bySchool("routes"));
export const transportAllocations = pgTable("transport_allocations", {
  ...base(), studentId: studentRef(),
  routeId: uuid("route_id").notNull().references(() => routes.id, { onDelete: "cascade" }),
  stop: text("stop"), fromDay: date("from_day").notNull(), toDay: date("to_day"),
  lat: doublePrecision("lat"), lng: doublePrecision("lng"), // the pick-up point on the map, for "the bus is near": lib/bus.ts
}, bySchool("transport_allocations"));
/** A bus on the road: the driver's phone sends where it is, parents and the school watch it. lib/bus.ts */
/** The way a trip will go: where it started, the pick-up points in order with about how many seconds from the start, and the line to draw. */
export type TripPlan = {
  start: [number, number] | null; stops: { id: string; at: [number, number]; s: number; raw?: number }[]; line: [number, number][]; road: boolean;
  end?: [number, number]; // the school, on the morning trip
  endRaw?: number; // raw: the seconds of that part alone as the service said, before what the bus learned. lib/bus-learn.ts
  done?: string[]; // the stops the bus has been to, or the driver ticked off
  jams?: Jam[]; // slow traffic on the line, when the routing service knows it
};
/** Slow traffic on a line: how bad (1 slow, 2 heavy, 3 standing), and from which point of the line to which. */
export type Jam = [level: number, from: number, to: number];
export const busTrips = pgTable("bus_trips", {
  ...base(), routeId: uuid("route_id").notNull().references(() => routes.id, { onDelete: "cascade" }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  driverUserId: uuid("driver_user_id").references(() => users.id, { onDelete: "set null" }), driverName: text("driver_name").notNull(),
  kind: text("kind").notNull().default("pickup"), // pickup (to school) | dropoff (back home)
  endedAt: timestamp("ended_at", { withTimezone: true }),
  lat: doublePrecision("lat"), lng: doublePrecision("lng"), accuracy: doublePrecision("accuracy"), speed: doublePrecision("speed"), // metres a second
  at: timestamp("at", { withTimezone: true }), // when the last position came
  trail: jsonb("trail").$type<[number, number][]>().notNull().default([]), // where it went, the last few hundred points
  told: jsonb("told").$type<string[]>().notNull().default([]), // transport places whose family heard "the bus is near" on this trip
  source: text("source").notNull().default("phone"), // phone (started on Drive the bus) | tracker (started by itself when the bus moved)
  restLat: doublePrecision("rest_lat"), restLng: doublePrecision("rest_lng"), movedAt: timestamp("moved_at", { withTimezone: true }), // a tracker trip ends when the bus stands still: lib/tracker.ts
  roads: jsonb("roads").$type<Record<string, { s: number; m: number; d?: number }>>().notNull().default({}), // by road from the bus to each pick-up point: seconds and metres. lib/routing.ts
  roadsAt: timestamp("roads_at", { withTimezone: true }), // when those were worked out
  plan: jsonb("plan").$type<TripPlan>(), // the way the bus will go, from where it started through the pick-up points in order. lib/bus-plan.ts
  leg: jsonb("leg").$type<OpenLeg>(), // the part being driven now, to learn from. lib/bus-learn.ts
}, (t) => [index("bus_trips_open_idx").on(t.schoolId, t.endedAt)]);
/** Parts of trips really driven, from one stop to the next: what the bus learns from. The last ten of each part. lib/bus-learn.ts */
export const busLegs = pgTable("bus_legs", {
  ...base(), routeId: uuid("route_id").notNull().references(() => routes.id, { onDelete: "cascade" }), tripId: uuid("trip_id").notNull().references(() => busTrips.id, { onDelete: "cascade" }), kind: text("kind").notNull(),
  fromLat: doublePrecision("from_lat").notNull(), fromLng: doublePrecision("from_lng").notNull(), toLat: doublePrecision("to_lat").notNull(), toLng: doublePrecision("to_lng").notNull(),
  seconds: integer("seconds").notNull(), est: integer("est"), road: boolean("road").notNull().default(false), // est: what was said before the trip, by road or in straight lines
  wait: integer("wait").notNull().default(0), metres: integer("metres").notNull(), line: jsonb("line").$type<LegPoint[]>().notNull(), // wait: seconds it stood at the stop before
}, (t) => [index("bus_legs_route_idx").on(t.schoolId, t.routeId, t.kind, t.createdAt)]);
export const assets = pgTable("assets", {
  ...base(), name: text("name").notNull(), category: text("category"), quantity: integer("quantity").notNull().default(1),
  unitCost: money("unit_cost"), location: text("location"), condition: text("condition").notNull().default("good"),
  boughtOn: date("bought_on"), supplier: text("supplier"),
}, bySchool("assets"));

/* ----------------------------------------- front office, welfare, communication */

export const enquiryCategories = pgTable("enquiry_categories", { ...base(), name: text("name").notNull() }, bySchool("enquiry_categories"));
export const enquiries = pgTable("enquiries", {
  ...base(), name: text("name").notNull(), phone: text("phone"), email: text("email"),
  categoryId: uuid("category_id").references(() => enquiryCategories.id, { onDelete: "set null" }),
  message: text("message").notNull(), status: text("status").notNull().default("new"), followUpOn: date("follow_up_on"), notes: text("notes"),
}, bySchool("enquiries"));
export const visitors = pgTable("visitors", {
  ...base(), name: text("name").notNull(), phone: text("phone"), purpose: text("purpose").notNull(), toSee: text("to_see"),
  day: date("day").notNull(), timeIn: time("time_in"), timeOut: time("time_out"),
}, bySchool("visitors"));
export const applications = pgTable("applications", {
  ...base(), firstName: text("first_name").notNull(), lastName: text("last_name").notNull(), gender: text("gender"), birthDate: date("birth_date"),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "set null" }),
  parentName: text("parent_name").notNull(), parentPhone: text("parent_phone").notNull(), parentEmail: text("parent_email"),
  address: text("address"), previousSchool: text("previous_school"), message: text("message"),
  status: text("status").notNull().default("new"), studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
}, bySchool("applications"));
export const complaints = pgTable("complaints", {
  ...base(), title: text("title").notNull(), raisedBy: text("raised_by").notNull(), phone: text("phone"), details: text("details"),
  day: date("day").notNull(), status: text("status").notNull().default("open"), resolution: text("resolution"),
}, bySchool("complaints"));
export const behaviour = pgTable("behaviour", {
  ...base(), studentId: studentRef(), kind: text("kind").notNull().default("concern"), title: text("title").notNull(),
  details: text("details"), day: date("day").notNull(), action: text("action"),
}, bySchool("behaviour"));
export const healthVisits = pgTable("health_visits", {
  ...base(), studentId: studentRef(), day: date("day").notNull(), complaint: text("complaint").notNull(), treatment: text("treatment"), notes: text("notes"),
}, bySchool("health_visits"));
export const notices = pgTable("notices", {
  ...base(), title: text("title").notNull(), body: text("body").notNull(), audience: text("audience").notNull().default("everyone"),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "cascade" }), // when audience is "department"
  publishOn: date("publish_on").notNull(), fileId: uuid("file_id"),
}, bySchool("notices"));
export const events = pgTable("events", {
  ...base(), title: text("title").notNull(), kind: text("kind").notNull().default("event"), startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on"), location: text("location"), details: text("details"),
}, bySchool("events"));
export const messages = pgTable("messages", {
  ...base(),
  senderId: uuid("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(), body: text("body").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (t) => [index("messages_to_idx").on(t.recipientId), index("messages_from_idx").on(t.senderId)]);
export const media = pgTable("media", {
  ...base(), title: text("title").notNull(), album: text("album"), url: text("url"), fileId: uuid("file_id"),
  onSite: boolean("on_site").notNull().default(false), // also shown on the school's website
}, bySchool("media"));
export const certificates = pgTable("certificates", {
  ...base(), name: text("name").notNull(), heading: text("heading").notNull(), body: text("body").notNull(),
  signatory: text("signatory"), signatory2: text("signatory2"),
  template: text("template").notNull().default("classic"), color: text("color").notNull().default("green"), // see lib/papers.ts
  options: jsonb("options").$type<Record<string, unknown>>().notNull().default({}), // a premium design made the school's own: lib/papers.ts certOptions
}, bySchool("certificates"));
/** Every SMS a school sent. Parts are what it costs; a failed message costs nothing. */
export const smsMessages = pgTable("sms_messages", {
  ...base(), to: text("to").notNull(), body: text("body").notNull(), parts: integer("parts").notNull(), kind: text("kind").notNull(), // manual | absence | receipt | reminder | login (kept without the password)
  ref: text("ref"), // so an automatic message goes once, for example absence:<student>:<day>
  status: text("status").notNull(), // queued | sent | failed | practice
  outsideId: text("outside_id"), error: text("error"), userName: text("user_name"),
}, (t) => [index("sms_school_idx").on(t.schoolId, t.createdAt), index("sms_ref_idx").on(t.schoolId, t.ref)]);
/** A text set for later through the AI assistant. Nothing goes until the person who set it approves it; then it goes once, at send_at.
    No school: the platform owner's text to a school. lib/reminders.ts */
export const smsReminders = pgTable("sms_reminders", {
  id: id(), createdAt: createdAt(), schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }), byName: text("by_name").notNull(),
  toKind: text("to_kind").notNull(), // parent | staff | school
  toId: uuid("to_id"), toName: text("to_name").notNull(), toPhone: text("to_phone").notNull(),
  body: text("body").notNull(), sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("proposed"), // proposed | approved | sending | sent | cancelled | failed
  approvedAt: timestamp("approved_at", { withTimezone: true }), doneAt: timestamp("done_at", { withTimezone: true }), error: text("error"),
}, (t) => [index("sms_reminders_due_idx").on(t.status, t.sendAt), index("sms_reminders_school_idx").on(t.schoolId, t.createdAt)]);
/** Each time someone used the AI: what was asked, by whom, and what it cost (US dollars, worked out from the words in and out). */
export const aiUses = pgTable("ai_uses", {
  id: id(), createdAt: createdAt(), schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }), // none for the platform owner's own questions
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }), userName: text("user_name").notNull(), role: text("role").notNull(),
  kind: text("kind").notNull(), // chat | lesson | questions | marking | comments | platform
  asked: text("asked").notNull(), model: text("model").notNull(),
  tokensIn: integer("tokens_in").notNull().default(0), tokensOut: integer("tokens_out").notNull().default(0),
  cost: numeric("cost", { precision: 12, scale: 6, mode: "number" }).notNull().default(0),
}, (t) => [index("ai_uses_school_idx").on(t.schoolId, t.createdAt)]);
/** Premium certificate designs a school bought. item is a design, or "all". */
export const designPurchases = pgTable("design_purchases", {
  ...base(), item: text("item").notNull(), amount: money("amount").notNull(), currency: text("currency").notNull(), method: text("method"), reference: text("reference"), proofId: uuid("proof_id"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  note: text("note"), decidedAt: timestamp("decided_at", { withTimezone: true }), userName: text("user_name"),
}, bySchool("design_purchases"));

/* ---------------------------------------------------------------- mobile money */

/** Mobile money goes through the platform owner's Bila key: the row with no school. A school's row holds the business name parents see, which balance at Bila is the school's own, and numbers for money sent by hand. */
export const momoAccounts = pgTable("momo_accounts", {
  id: id(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }), // null = the platform owner
  provider: text("provider").notNull().default("off"), // off | practice | bila (older rows may name a service that was taken out)
  live: boolean("live").notNull().default(false), // false = the provider's test system
  settings: jsonb("settings").$type<Record<string, string>>().notNull().default({}), // the owner's keys; on a school's row its business name and its balance at Bila (merchant…): lib/momo.ts merchantOf
  numbers: text("numbers"), // numbers payers can send money to by themselves
  cardKey: text("card_key"), // no longer filled in: only older card payments are checked with it
  flwKey: text("flw_key"), // no longer used: Flutterwave was taken out
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("momo_accounts_school_uq").on(t.schoolId)]);

/** A request sent to a payer's phone, or a payment a parent reported with its transaction code. */
export const momoPayments = pgTable("momo_payments", {
  ...base(),
  kind: text("kind").notNull(), // fee | rent | purchase (a design, the date stamp or SMS, bought from the owner) | statement (the platform's monthly commission statement)
  provider: text("provider").notNull(), // practice | lenco | bila | mpesa | mtn | airtel | manual | stripe (card) | flutterwave
  status: text("status").notNull().default("waiting"), // waiting | paid | failed
  phone: text("phone").notNull(),
  amount: money("amount").notNull(),
  fee: money("fee").notNull().default(0), // Flutterwave's fee, paid by the payer on top of the amount
  link: text("link"), // Flutterwave's payment page, so a payer who left can carry on
  currency: text("currency").notNull(),
  invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "no action" }),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }),
  cycle: text("cycle"),
  item: text("item"), // what a purchase is for, as in design_purchases.item
  statementId: uuid("statement_id").references(() => commissionStatements.id, { onDelete: "no action" }), // what a statement payment pays
  merchant: text("merchant"), // for school fees: the school's own balance at Bila that the money goes to. Empty = the platform owner's wallet
  taken: money("taken").notNull().default(0), // the platform's commission, which Bila kept apart as the parent paid
  outsideId: text("outside_id"), // the provider's id for the request
  receipt: text("receipt"), // the provider's transaction number
  message: text("message"),
  token: text("token").notNull(), // secret part of the address the provider reports back to
  userId: uuid("user_id"), userName: text("user_name"),
  paymentId: uuid("payment_id"), rentPaymentId: uuid("rent_payment_id"), purchaseId: uuid("purchase_id"),
  doneAt: timestamp("done_at", { withTimezone: true }),
}, (t) => [index("momo_payments_school_idx").on(t.schoolId, t.createdAt), uniqueIndex("momo_payments_token_uq").on(t.token), index("momo_payments_invoice_idx").on(t.invoiceId)]);

/* --------------------------------------------------------------- notifications */

/** Something that rings and pops up for one person until they open it. `kind` picks the heading, in the reader's language. */
export const alerts = pgTable("alerts", {
  ...base(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // see lib/alerts.ts
  title: text("title").notNull(), fromName: text("from_name"), href: text("href").notNull(),
  seenAt: timestamp("seen_at", { withTimezone: true }),
}, (t) => [index("alerts_user_idx").on(t.userId, t.createdAt), index("alerts_school_idx").on(t.schoolId)]);
/** Phones and computers that get notifications while the site is closed. Tied to the sign-in, so signing out stops them. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  endpoint: text("endpoint").notNull().unique(), p256dh: text("p256dh").notNull(), auth: text("auth").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull().references(() => userSessions.id, { onDelete: "cascade" }),
  lang: text("lang").notNull().default("en"), createdAt: createdAt(),
}, (t) => [index("push_user_idx").on(t.userId)]);
/** The site's own signing keys for push. Made by itself the first time. */
/** Visits to the public pages (the front page, sign-up, school websites), counted without keeping anyone's address.
    visitor is a code that changes every day, so a person can be counted once a day but never followed. */
export const visits = pgTable("visits", {
  id: id(), createdAt: createdAt(), day: date("day").notNull(),
  path: text("path").notNull(), schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  visitor: text("visitor").notNull(), country: text("country"), device: text("device").notNull(), source: text("source").notNull(),
}, (t) => [index("visits_day_idx").on(t.day), index("visits_school_idx").on(t.schoolId, t.day)]);
export const pushKeys = pgTable("push_keys", { id: integer("id").primaryKey().default(1), publicKey: text("public_key").notNull(), privateKey: text("private_key").notNull() });

/* ---------------------------------------------------------------- emails to parents */

/** The one mail account the whole system sends from. Set up by the platform owner. */
export const mailSettings = pgTable("mail_settings", {
  id: integer("id").primaryKey().default(1), enabled: boolean("enabled").notNull().default(false),
  service: text("service").notNull(), fromEmail: text("from_email").notNull(), host: text("host").notNull(), port: integer("port").notNull(),
  username: text("username").notNull(), password: text("password").notNull(), site: text("site").notNull(), // this site's address, for links
  error: text("error"), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/** News waiting to be emailed, and what was sent in the last 90 days. */
export const emails = pgTable("emails", {
  ...base(), parentId: uuid("parent_id").notNull().references(() => parents.id, { onDelete: "cascade" }), toEmail: text("to_email").notNull(),
  kind: text("kind").notNull(), child: text("child").notNull(), title: text("title").notNull(), fromName: text("from_name"), href: text("href").notNull(),
  status: text("status").notNull().default("queued"), // queued | sending | sent | failed
  tries: integer("tries").notNull().default(0), error: text("error"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }), sentAt: timestamp("sent_at", { withTimezone: true }),
}, (t) => [index("emails_status_idx").on(t.status, t.createdAt), index("emails_school_idx").on(t.schoolId, t.createdAt), index("emails_parent_idx").on(t.parentId)]);

/* ------------------------------------------------------- refunds and payment checks */

/** Money a school paid back to a payer, against one receipt. The school pays it back itself (no payment service is asked to move money);
    this records it, takes it off the invoice and gives back the matching part of the platform's commission. */
export const refunds = pgTable("refunds", {
  ...base(), paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "no action" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "no action" }), studentId: uuid("student_id").notNull(),
  number: text("number").notNull(), amount: money("amount").notNull(), fromExcess: money("from_excess").notNull().default(0), // the part of it that was more than the invoice owed
  method: text("method").notNull(), reference: text("reference"), refundedOn: date("refunded_on").notNull(), reason: text("reason").notNull(),
  commission: money("commission").notNull().default(0), // the platform's commission given back for this refund
  userId: uuid("user_id"), userName: text("user_name"), token: text("token").notNull(), // token: one form sent twice is one refund
  voided: boolean("voided").notNull().default(false), voidReason: text("void_reason"), voidedAt: timestamp("voided_at", { withTimezone: true }), voidedBy: text("voided_by"),
}, (t) => [uniqueIndex("refund_no_uq").on(t.schoolId, t.number), uniqueIndex("refund_token_uq").on(t.schoolId, t.token), index("refunds_payment_idx").on(t.paymentId), index("refunds_day_idx").on(t.schoolId, t.refundedOn)]);

/** Something a payment check found that a person should look at. One open problem per thing; it closes when fixed, or by hand with a note. */
export const paymentIssues = pgTable("payment_issues", {
  id: uuid("id").primaryKey().defaultRandom(), createdAt: createdAt(), schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // missed | not_received | amount | unchecked | no_receipt | invoice_total | ledger | overpaid
  subject: text("subject").notNull(), // the id of the online payment, receipt or invoice it is about
  momoPaymentId: uuid("momo_payment_id"), paymentId: uuid("payment_id"), invoiceId: uuid("invoice_id"),
  detail: text("detail").notNull(), amount: money("amount"), currency: text("currency"), seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("open"), // open | resolved
  resolvedAt: timestamp("resolved_at", { withTimezone: true }), resolvedBy: text("resolved_by"), resolution: text("resolution"),
}, (t) => [uniqueIndex("payment_issues_open_uq").on(t.kind, t.subject).where(sql`status = 'open'`), index("payment_issues_school_idx").on(t.schoolId, t.status)]);

/** Each run of the payment checks, and what it found. */
export const paymentChecks = pgTable("payment_checks", {
  id: uuid("id").primaryKey().defaultRandom(), createdAt: createdAt(), schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }), // null: every school
  fromDay: date("from_day").notNull(), toDay: date("to_day").notNull(), by: text("by").notNull(),
  looked: integer("looked").notNull().default(0), asked: integer("asked").notNull().default(0), matched: integer("matched").notNull().default(0),
  found: integer("found").notNull().default(0), closed: integer("closed").notNull().default(0), fixed: integer("fixed").notNull().default(0), errors: integer("errors").notNull().default(0),
  status: text("status").notNull().default("running"), // running | done | failed
  finishedAt: timestamp("finished_at", { withTimezone: true }), note: text("note"),
}, (t) => [index("payment_checks_school_idx").on(t.schoolId, t.createdAt), index("payment_checks_day_idx").on(t.createdAt)]);
/* ------------------------------------------------ the school's own money controls */

/** One row per school, set by the proprietor (or the administrator while the school has no proprietor login). No row: approvals off, alerts at these defaults.
    Amounts are in the school's currency. See lib/approvals.ts and lib/proprietor.ts. */
export const financeSettings = pgTable("finance_settings", {
  schoolId: uuid("school_id").primaryKey().references(() => schools.id, { onDelete: "cascade" }),
  approvalsOn: boolean("approvals_on").notNull().default(false), // off: expenses are recorded as paid straight away, as before
  accountantLimit: money("accountant_limit").notNull().default(0), // an accountant may approve up to this
  adminLimit: money("admin_limit"), // an administrator up to this, and the proprietor above it. None: administrators approve any amount
  selfApproval: boolean("self_approval").notNull().default(false), // may someone approve an expense they asked for themselves
  largeExpense: money("large_expense"), // the proprietor is told of every expense from this amount. None: not told
  unusualTimes: numeric("unusual_times", { precision: 6, scale: 2, mode: "number" }).default(3), // an expense this many times its category's usual one. None: off
  overduePercent: integer("overdue_percent").default(25), // overdue fees above this share of what was billed this year. None: off
  waitingDays: integer("waiting_days").default(3), // payments still unchecked after this many days. None: off
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(), updatedBy: text("updated_by"),
});

/** Every decision on an expense or a purchase request: who, as what, at what level, for what amount, and why. Never changed afterwards. */
export const expenseApprovals = pgTable("expense_approvals", {
  ...base(),
  expenseId: uuid("expense_id").references(() => expenses.id, { onDelete: "no action" }),
  purchaseId: uuid("purchase_id").references((): AnyPgColumn => purchaseRequests.id, { onDelete: "no action" }),
  reference: text("reference").notNull(), // the expense's title or the request's number, as it was
  decision: text("decision").notNull(), // submitted | recommended | approved | rejected | cancelled
  level: integer("level"), amount: money("amount").notNull(), currency: text("currency").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }), userName: text("user_name").notNull(), role: text("role").notNull(),
  reason: text("reason"),
}, (t) => [index("expense_approvals_expense_idx").on(t.expenseId), index("expense_approvals_purchase_idx").on(t.purchaseId), index("expense_approvals_school_idx").on(t.schoolId, t.createdAt),
  check("expense_approvals_subject_ck", sql`(${t.expenseId} is not null) <> (${t.purchaseId} is not null)`)]);

/** The money record history: every addition, change, removal, decision and payment, with what it was before and after.
    Rows are only ever added; the database refuses to change one (migration 0018). The proprietor reads it as the financial activity timeline. */
export const financeChanges = pgTable("finance_changes", {
  ...base(),
  entity: text("entity").notNull(), // expense | income | fee-structure | fee-type | expense-category | supplier | purchase | quotation | budget | settings
  entityId: uuid("entity_id"), reference: text("reference"), // the record's title or number, as it was
  action: text("action").notNull(), // added | changed | removed | submitted | recommended | approved | rejected | payment_pending | paid | cancelled | reversed
  amount: money("amount"), before: jsonb("before").$type<Record<string, unknown> | null>(), after: jsonb("after").$type<Record<string, unknown> | null>(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }), userName: text("user_name").notNull(), role: text("role").notNull(),
  note: text("note"),
}, (t) => [index("finance_changes_school_idx").on(t.schoolId, t.createdAt), index("finance_changes_entity_idx").on(t.entityId)]);

/** Who the school buys from. */
export const suppliers = pgTable("suppliers", {
  ...base(), name: text("name").notNull(), contact: text("contact"), phone: text("phone"), email: text("email"), address: text("address"),
  supplies: text("supplies"), notes: text("notes"), active: boolean("active").notNull().default(true),
}, bySchool("suppliers"));

/** Something the school wants to buy. Quotations are compared, one is chosen and the request goes for approval like an expense.
    Once approved it becomes an approved expense (expenses.purchase_id), which is paid the usual way. */
export const purchaseRequests = pgTable("purchase_requests", {
  ...base(), number: text("number").notNull(), title: text("title").notNull(), description: text("description"),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  categoryId: uuid("category_id").references(() => expenseCategories.id, { onDelete: "set null" }),
  budgetId: uuid("budget_id").references((): AnyPgColumn => budgets.id, { onDelete: "set null" }),
  neededBy: date("needed_by"), estimate: money("estimate").notNull().default(0),
  status: text("status").notNull().default("draft"), // draft | submitted | pending | approved | rejected | cancelled
  level: integer("level"), chosenQuoteId: uuid("chosen_quote_id"), expenseId: uuid("expense_id"),
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }), requestedName: text("requested_name"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }), decidedAt: timestamp("decided_at", { withTimezone: true }), reason: text("reason"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("purchase_requests_no_uq").on(t.schoolId, t.number), index("purchase_requests_status_idx").on(t.schoolId, t.status)]);

/** A supplier's price for a purchase request. */
export const quotations = pgTable("quotations", {
  ...base(), purchaseId: uuid("purchase_id").notNull().references(() => purchaseRequests.id, { onDelete: "no action" }),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id, { onDelete: "no action" }),
  amount: money("amount").notNull(), validUntil: date("valid_until"), reference: text("reference"), fileId: uuid("file_id"), notes: text("notes"),
  addedBy: text("added_by"),
}, (t) => [index("quotations_purchase_idx").on(t.purchaseId), check("quotations_amount_ck", sql`${t.amount} >= 0`)]);

/** What the school means to spend on a category or a department between two dates. Spending is counted from paid expenses, so it needs no upkeep. */
export const budgets = pgTable("budgets", {
  ...base(), name: text("name").notNull(),
  categoryId: uuid("category_id").references(() => expenseCategories.id, { onDelete: "set null" }),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  startsOn: date("starts_on").notNull(), endsOn: date("ends_on").notNull(), amount: money("amount").notNull(), notes: text("notes"),
}, (t) => [...bySchool("budgets")(t), check("budgets_amount_ck", sql`${t.amount} >= 0`), check("budgets_dates_ck", sql`${t.endsOn} >= ${t.startsOn}`)]);

/* ------------------------------------------------------------------ monthly statements */

/** What a school owes the platform for one month's commission, in one currency. Lines say what it is made of; payments settle it. */
export const commissionStatements = pgTable("commission_statements", {
  ...base(), number: text("number").notNull(), month: text("month").notNull(), currency: text("currency").notNull(), // month: YYYY-MM
  periodTo: date("period_to").notNull(), issuedOn: date("issued_on").notNull(), dueOn: date("due_on").notNull(),
  charges: money("charges").notNull().default(0), adjustments: money("adjustments").notNull().default(0), credit: money("credit").notNull().default(0), // credit: brought from an earlier statement, below 0
  total: money("total").notNull(), paid: money("paid").notNull().default(0), payments: integer("payments").notNull().default(0), // payments: how many school payments it bills
  status: text("status").notNull().default("issued"), // issued | settled | cancelled
  settledAt: timestamp("settled_at", { withTimezone: true }), carriedTo: uuid("carried_to"), // the statement a credit from this one was taken to
  issuedBy: text("issued_by").notNull(), note: text("note"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }), cancelledBy: text("cancelled_by"), cancelReason: text("cancel_reason"),
}, (t) => [uniqueIndex("commission_statements_no_uq").on(t.schoolId, t.number), uniqueIndex("commission_statements_month_uq").on(t.schoolId, t.month, t.currency).where(sql`status <> 'cancelled'`), index("commission_statements_school_idx").on(t.schoolId, t.createdAt)]);
export const statementLines = pgTable("statement_lines", {
  id: id(), statementId: uuid("statement_id").notNull().references(() => commissionStatements.id, { onDelete: "cascade" }),
  commissionId: uuid("commission_id").references(() => platformCommissions.id, { onDelete: "set null" }), // none for a credit brought forward
  kind: text("kind").notNull(), // charge | adjustment | credit
  amount: money("amount").notNull(), before: money("before").notNull().default(0), // before: what had been billed for it, so cancelling puts it back
  paidOn: date("paid_on"), detail: text("detail").notNull(),
}, (t) => [index("statement_lines_statement_idx").on(t.statementId), index("statement_lines_commission_idx").on(t.commissionId)]);
export const statementPayments = pgTable("statement_payments", {
  ...base(), statementId: uuid("statement_id").notNull().references(() => commissionStatements.id, { onDelete: "cascade" }),
  amount: money("amount").notNull(), currency: text("currency").notNull(), method: text("method").notNull(), reference: text("reference"), paidOn: date("paid_on").notNull(),
  source: text("source").notNull(), // owner: recorded by the platform owner | school: reported by the school, to be checked | online: confirmed by the payment service
  status: text("status").notNull().default("approved"), // pending | approved | rejected | cancelled
  momoPaymentId: uuid("momo_payment_id"), userName: text("user_name"), decidedBy: text("decided_by"), decidedAt: timestamp("decided_at", { withTimezone: true }), note: text("note"),
}, (t) => [index("statement_payments_statement_idx").on(t.statementId), index("statement_payments_school_idx").on(t.schoolId, t.status), uniqueIndex("statement_payments_momo_uq").on(t.momoPaymentId)]);
