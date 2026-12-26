/** Families a school hopes to win: people who enquired or applied for a place. Groups and choices only, so it is safe to test;
    the list comes from smsProspects in sms.ts. */

/** Who may text them: the people who answer enquiries, on plans with the front office. SMS is on every plan. */
export const FOLLOW_UP_ROLES = ["admin", "receptionist"];
export const mayFollowUp = (ctx: { role: string; has: (m: "frontoffice") => boolean }) => FOLLOW_UP_ROLES.includes(ctx.role) && ctx.has("frontoffice");
/** The same phone written differently counts once: the last 9 digits. */
export const phoneKey = (phone: string | null) => (phone ?? "").replace(/\D/g, "").slice(-9);

export const PROSPECT_GROUPS = {
  enquired: "Everyone who enquired",
  "enquired-new": "Enquiries not answered yet",
  applied: "Applicants waiting for an answer",
  admitted: "Admitted applicants",
} as const;
export type ProspectGroup = keyof typeof PROSPECT_GROUPS;
export const isProspectGroup = (x: string): x is ProspectGroup => Object.hasOwn(PROSPECT_GROUPS, x);
/** How far back to look, in days. 0 is any time. */
export const PROSPECT_DAYS: Record<string, string> = { "30": "In the last 30 days", "90": "In the last 3 months", "365": "In the last year", "0": "Any time" };
export const prospectDays = (x: unknown) => (typeof x === "string" && Object.hasOwn(PROSPECT_DAYS, x) ? Number(x) : 90);

export type Prospect = { kind: "enquiry" | "application"; id: string; name: string; child: string; phone: string | null; status: string; at: Date };
const inGroup = (p: Prospect, g: ProspectGroup) =>
  g === "enquired" ? p.kind === "enquiry" && (p.status === "new" || p.status === "contacted")
  : g === "enquired-new" ? p.kind === "enquiry" && p.status === "new"
  : g === "applied" ? p.kind === "application" && (p.status === "new" || p.status === "interview")
  : p.kind === "application" && p.status === "admitted";
/** The people of one group who asked within the days given, with a phone, each phone number only once. Closed enquiries and turned-down applications are never included. */
export function prospectsIn(list: Prospect[], group: ProspectGroup, days: number, now = new Date()) {
  const from = days > 0 ? now.getTime() - days * 86_400_000 : -Infinity; const seen = new Set<string>();
  return list.filter((p) => {
    if (!inGroup(p, group) || p.at.getTime() < from) return false;
    const key = phoneKey(p.phone); if (key.length < 7 || seen.has(key)) return false;
    seen.add(key); return true;
  });
}
/** Messages to start from. {parent} is the person who asked, {child} the child who applied. */
export const PROSPECT_IDEAS: { label: string; text: string; for: ProspectGroup[] }[] = [
  { label: "Invite to the open day", for: ["enquired", "enquired-new", "applied"], text: "Dear {parent}, you are invited to our open day on Saturday at 09:00. Come and see the classrooms and meet the teachers." },
  { label: "Places still available", for: ["enquired", "enquired-new"], text: "Dear {parent}, thank you for asking about our school. Places are still open for next term. Visit us or call to secure one." },
  { label: "Complete the application", for: ["applied"], text: "Dear {parent}, thank you for applying for {child}. Please bring the birth certificate and last school report to the office." },
  { label: "Welcome, you are admitted", for: ["admitted"], text: "Dear {parent}, {child} has been admitted! Please visit the office to complete enrolment and collect the list of requirements." },
];
