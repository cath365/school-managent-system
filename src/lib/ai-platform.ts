import "server-only";
/* What the platform owner's assistant can look up: the schools as businesses, never what is inside them.
   Signed-up schools, their subscriptions and rent, the commission on fees paid through the system, AI spending,
   and how the background work is going (emails, SMS, payment checks, support). No pupil, parent or staff record
   is read, and no phone number, email address or money record of a family is sent. Read only, like the school assistant. */
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { and, desc, eq, gte, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { STATE_LABEL, allSchools } from "./schools";
import { ZONE, currencies, readFilters, summary, bySchool as commissionBySchool } from "./revenue";
import { onClock, proposeOwnerText } from "./reminders";
import { KINDS, lastRuns, openCounts } from "./reconcile";

type Platform = { graceDays: number; currency: string };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A date written YYYY-MM-DD");
const round = (n: number) => Math.round(n * 100) / 100;
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const cnt = sql<number>`count(*)::int`;
const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export function platformTools(db: DB, platform: Platform, today: string, owner?: { id: string; name: string }): ToolSet {
  const schools = () => allSchools(db, platform.graceDays);
  return {
    ...(owner && { remind_school_by_sms: tool({
      description: "Prepare one text message (SMS) from you to one school's phone, to go now or at a set time. It is NOT sent: the owner sees a card and must tap Approve, and can cancel it until it goes. Paid from the owner's Zambox wallet.",
      inputSchema: z.object({ school: z.string().describe("Part of the school's name"), message: z.string().describe("The text itself, under 160 characters when possible"), sendAt: z.string().describe("When, on the Lusaka clock, written YYYY-MM-DDTHH:MM; or now") }),
      execute: (i) => proposeOwnerText(db, { userId: owner.id, byName: owner.name, tz: ZONE }, i),
    }) }),
    platform_overview: tool({
      description: "The platform at a glance: schools by where their subscription stands (free trial, paying, payment due, ended, paused), active pupils on the platform, paying schools by plan, schools that joined each month for the last 12 months, trials and paid time ending in the next 14 days, and schools nobody has signed in to for 14 days.",
      inputSchema: z.object({}),
      execute: async () => {
        const all = await schools(); const soon = (x: (typeof all)[number]) => x.rent.open && x.rent.daysLeft <= 14; const quiet = Date.now() - 14 * 864e5;
        const byState = Object.fromEntries(Object.entries(STATE_LABEL).map(([k, label]) => [label, all.filter((x) => x.rent.state === k).length]));
        const plans: Record<string, number> = {}; for (const x of all) if (x.rent.paid && x.rent.open) plans[x.plan?.name ?? "No plan"] = (plans[x.plan?.name ?? "No plan"] ?? 0) + 1;
        const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 12 + i, 1)); return d.toISOString().slice(0, 7); });
        return {
          today, schools: all.length, byState, activePupils: all.reduce((n, x) => n + x.students, 0), payingByPlan: plans,
          joinedByMonth: months.map((m) => ({ month: m, joined: all.filter((x) => x.x.createdAt.toISOString().slice(0, 7) === m).length })),
          endingSoon: all.filter(soon).sort((a, b) => +a.rent.end - +b.rent.end).map((x) => ({ school: x.x.name, state: STATE_LABEL[x.rent.state], ends: ymd(x.rent.end), daysLeft: x.rent.daysLeft })),
          notSignedInFor14Days: all.filter((x) => x.rent.open && (!x.seen || new Date(x.seen).getTime() < quiet)).map((x) => ({ school: x.x.name, lastSignIn: x.seen ? String(x.seen).slice(0, 10) : "never" })),
        };
      },
    }),

    rent_income: tool({
      description: "Subscription (rent) money between two dates: approved payments by month and by plan, in each currency, and payments still waiting for the owner to approve.",
      inputSchema: z.object({ from: day, to: day }),
      execute: async ({ from, to }) => {
        const r = s.rentPayments; const on = sql`(${r.decidedAt})::date`;
        const [byMonth, byPlan, [waiting]] = await Promise.all([
          db.select({ month: sql<string>`to_char(${r.decidedAt}, 'YYYY-MM')`, currency: r.currency, n: cnt, sum: sql<number>`sum(${r.amount})::float8` }).from(r).where(and(eq(r.status, "approved"), sql`${on} between ${from} and ${to}`)).groupBy(sql`1`, r.currency).orderBy(sql`1`),
          db.select({ plan: r.planName, cycle: r.cycle, currency: r.currency, n: cnt, sum: sql<number>`sum(${r.amount})::float8` }).from(r).where(and(eq(r.status, "approved"), sql`${on} between ${from} and ${to}`)).groupBy(r.planName, r.cycle, r.currency).orderBy(desc(sql`5`)),
          db.select({ n: cnt, sum: sql<number>`coalesce(sum(${r.amount}), 0)::float8` }).from(r).where(eq(r.status, "pending")),
        ]);
        return { from, to, byMonth: byMonth.map((m) => ({ ...m, sum: round(m.sum) })), byPlan: byPlan.map((p) => ({ ...p, sum: round(p.sum) })), waitingForApproval: { payments: waiting.n, amount: round(waiting.sum) } };
      },
    }),

    commission_income: tool({
      description: "Commission the platform earned on school fees paid through the system between two dates, in each currency: fees paid, commission kept, owed and settled, reversed, and the schools that brought the most. Test payments are left out.",
      inputSchema: z.object({ from: day, to: day }),
      execute: async ({ from, to }) => {
        const list = await currencies(db);
        const out = await Promise.all(list.map(async (currency) => {
          const f = { ...readFilters({ from, to }), currency }; const [t, top] = await Promise.all([summary(db, f), commissionBySchool(db, f, { limit: 10 })]);
          return { currency, payments: t.payments, feesPaid: t.volume, commission: t.net, owed: t.owed, settled: t.settled, reversed: t.reversed, schools: t.schools, topSchools: top.rows.map((r) => ({ school: r.name, payments: r.payments, commission: r.net })) };
        }));
        return { from, to, byCurrency: out.filter((c) => c.payments || c.commission), ...(!out.some((c) => c.payments) && { note: "No fees were paid through the system in these dates." }) };
      },
    }),

    school_lookup: tool({
      description: "One school's account, found by part of its name: subscription state and plan, trial end and paid-until dates, active pupils and staff, when someone last signed in, this month's AI use against its allowance, support tickets open and the owner's own notes. Nothing about its pupils, families or staff by name.",
      inputSchema: z.object({ name: z.string().describe("Part of the school's name") }),
      execute: async ({ name }) => {
        const q = name.trim().replace(/[%_\\]/g, "").toLowerCase(); if (!q) return { note: "Give part of the school's name." };
        const found = (await schools()).filter((x) => x.x.name.toLowerCase().includes(q));
        if (!found.length) return { note: "No school matches." };
        if (found.length > 1) return { note: "More than one school matches. Ask which one is meant.", matches: found.slice(0, 20).map((x) => x.x.name) };
        const x = found[0]; const id = x.x.id; const since = monthStart();
        const [[staff], [ai], [tickets]] = await Promise.all([
          db.select({ n: cnt }).from(s.staff).where(and(eq(s.staff.schoolId, id), eq(s.staff.status, "active"))),
          db.select({ cost: sql<number>`coalesce(sum(${s.aiUses.cost}), 0)::float8`, n: cnt }).from(s.aiUses).where(and(eq(s.aiUses.schoolId, id), gte(s.aiUses.createdAt, since))),
          db.select({ n: cnt }).from(s.tickets).where(and(eq(s.tickets.schoolId, id), ne(s.tickets.status, "closed"))),
        ]);
        return {
          school: x.x.name, place: [x.x.city, x.x.country].filter(Boolean).join(", ") || null, joined: ymd(x.x.createdAt), state: STATE_LABEL[x.rent.state], plan: x.plan?.name ?? null,
          trialEnds: ymd(x.x.trialEndsAt), paidUntil: ymd(x.x.paidUntil), daysLeft: x.rent.daysLeft, ...(x.x.suspendedAt && { pausedBecause: x.x.suspendReason }),
          activePupils: x.students, activeStaff: staff.n, lastSignIn: x.seen ? String(x.seen).slice(0, 10) : "never",
          aiThisMonth: { usdSpent: round(ai.cost), uses: ai.n, usdAllowance: x.x.aiLimit ?? null }, supportTicketsOpen: tickets.n, ownerNotes: x.x.ownerNotes,
        };
      },
    }),

    system_health: tool({
      description: "How the platform's background work is going: emails and SMS sent and failed in the last 7 days, payment problems still open and the last payment check, support tickets waiting, website visits in the last 7 days and what the AI cost this month. Server speed and errors are not kept in the app; they are in the Vercel dashboard.",
      inputSchema: z.object({}),
      execute: async () => {
        const week = sql`now() - interval '7 days'`; const since = monthStart();
        const [mail, sms, open, [run], tickets, [visits], [aiSchools], [aiOwner]] = await Promise.all([
          db.select({ status: s.emails.status, n: cnt }).from(s.emails).where(sql`${s.emails.createdAt} >= ${week}`).groupBy(s.emails.status),
          db.select({ status: s.smsMessages.status, n: cnt, parts: sql<number>`sum(${s.smsMessages.parts})::int` }).from(s.smsMessages).where(sql`${s.smsMessages.createdAt} >= ${week}`).groupBy(s.smsMessages.status),
          openCounts(db, { owner: true }), lastRuns(db, null, 1),
          db.select({ status: s.tickets.status, n: cnt, oldest: sql<string>`min(${s.tickets.updatedAt})::date::text` }).from(s.tickets).where(ne(s.tickets.status, "closed")).groupBy(s.tickets.status),
          db.select({ n: cnt, people: sql<number>`count(distinct ${s.visits.visitor})::int` }).from(s.visits).where(gte(s.visits.day, sql`(current_date - 6)`)),
          db.select({ cost: sql<number>`coalesce(sum(${s.aiUses.cost}), 0)::float8`, n: cnt, schools: sql<number>`count(distinct ${s.aiUses.schoolId})::int` }).from(s.aiUses).where(and(isNotNull(s.aiUses.schoolId), gte(s.aiUses.createdAt, since))),
          db.select({ cost: sql<number>`coalesce(sum(${s.aiUses.cost}), 0)::float8`, n: cnt }).from(s.aiUses).where(and(isNull(s.aiUses.schoolId), gte(s.aiUses.createdAt, since))),
        ]);
        const by = (rows: { status: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r.status, r.n]));
        return {
          last7Days: { emails: by(mail), sms: by(sms), smsParts: sms.reduce((n, r) => n + (r.parts ?? 0), 0), websiteVisits: visits.n, websiteVisitors: visits.people },
          paymentProblemsOpen: open.map((o) => ({ kind: KINDS[o.kind]?.label ?? o.kind, count: Number(o.n) })), lastPaymentCheck: run ? { at: run.createdAt.toISOString().slice(0, 16).replace("T", " ") } : null,
          supportTickets: tickets.map((t) => ({ status: t.status, count: t.n, oldestWaitingSince: t.oldest })),
          aiThisMonth: { usdBySchools: round(aiSchools.cost), schoolUses: aiSchools.n, schools: aiSchools.schools, usdByOwner: round(aiOwner.cost), ownerUses: aiOwner.n },
          notKept: "Server speed, errors and up-time are not recorded in the app. The Vercel dashboard (Observability and Logs) shows them.",
        };
      },
    }),
  };
}

/** Plans and schools in a few lines, for the owner's assistant to start from. */
export const ownerBrief = (platform: { name: string; currency: string }, today: string) => [
  `You work for ${platform.name}, a school management system that schools rent. You are helping the platform owner. Today is ${today}; the time in Lusaka now is ${onClock(new Date(), ZONE)}. Rent is mostly in ${platform.currency}.`,
  "Write in English, in plain words, with short paragraphs and simple lists that start with \"- \". Do not use tables or ** marks.",
  "Use the tools before answering about schools, subscriptions, money or how the system is running, and say in plain words what each number comes from, never a tool's own name. Never make up names or numbers. If no tool can tell you something, say so and say which page of the owner's control panel (under /platform) shows it.",
  "You only see schools as accounts: never pupils, parents or staff. You can't change anything or approve payments. To text a school, prepare it with remind_school_by_sms: it goes only once the owner taps Approve on the card, so never say a text was sent. Advice on a decision is advice: give the facts and leave the decision to the owner.",
  "Money in different currencies is never added together.",
].join("\n");

export const PLATFORM_TOOL_LABELS: Record<string, string> = {
  remind_school_by_sms: "a text to prepare", platform_overview: "the schools and subscriptions", rent_income: "rent received", commission_income: "commission", school_lookup: "a school's account", system_health: "how the system is running",
};
