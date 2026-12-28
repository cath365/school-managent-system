import "server-only";
/* The AI: which model answers, what it costs, each school's monthly allowance, and the record of every use.
   It goes through Vercel AI Gateway: AI_GATEWAY_API_KEY, or on Vercel the project's own sign-in (OIDC) with no key at all.
   AI_TEST_URL points at a stand-in that answers the same way, for tests: tests/ai-stub.mjs. */
import { createGateway, gateway, type LanguageModel, type LanguageModelUsage } from "ai";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, underLimit } from "./core";
import { translateMessage } from "./i18n";

/** The models the owner can choose from, with what they cost in US dollars for a million tokens (about 750,000 words) in and out. */
export const AI_MODELS = {
  "anthropic/claude-opus-5.6": { label: "Claude Opus 5.6: the best answers", in: 4, out: 20 },
  "anthropic/claude-sonnet-5.6": { label: "Claude Sonnet 5.6: very good, half the price", in: 2, out: 10 },
  "openai/gpt-6.2-sol": { label: "GPT-6.2 Sol, from the makers of ChatGPT: very good", in: 2, out: 10 },
  "anthropic/claude-haiku-5.5": { label: "Claude Haiku 5.5: the cheapest, for simple work", in: 0.1, out: 0.5 },
} as const;
export type AiModel = keyof typeof AI_MODELS;
export const DEFAULT_MODEL: AiModel = "anthropic/claude-opus-5.6";
export const DEFAULT_LIMIT = 5; // US dollars a school may use each month, until the owner sets something else
export const AI_KINDS = { chat: "Assistant", lesson: "Lesson plan", questions: "Exam questions", marking: "Marking", comments: "Report comments", platform: "Platform owner" } as const;
export type AiKind = keyof typeof AI_KINDS;

type AiSettings = { ai: { model?: string; limit?: number } };
export const modelOf = (p: AiSettings): AiModel => (p.ai.model && p.ai.model in AI_MODELS ? p.ai.model as AiModel : DEFAULT_MODEL);
export const limitOf = (school: { aiLimit: number | null }, p: AiSettings) => school.aiLimit ?? p.ai.limit ?? DEFAULT_LIMIT;
/** Whether the app can reach the AI: a key, or running on Vercel where the project signs in by itself. */
export const aiConnected = () => !!(process.env.AI_GATEWAY_API_KEY?.trim() || process.env.AI_TEST_URL?.trim() || process.env.VERCEL === "1");

export function aiModel(id: AiModel): LanguageModel {
  const test = process.env.AI_TEST_URL?.trim();
  return test ? createGateway({ baseURL: test, apiKey: "test" })(id) : gateway(id);
}
/** Sent with every call: the providers may not train their models on what schools send. */
export const AI_OPTIONS = { providerOptions: { gateway: { disallowPromptTraining: true } } };

/** What a call cost, in US dollars. Words read from the cache cost a tenth, words written to it a quarter more. */
export function costOf(model: AiModel, u: Partial<Pick<LanguageModelUsage, "inputTokens" | "outputTokens" | "inputTokenDetails">>) {
  const p = AI_MODELS[model] ?? AI_MODELS[DEFAULT_MODEL]; const d = u.inputTokenDetails;
  const read = d?.cacheReadTokens ?? 0, write = d?.cacheWriteTokens ?? 0, plain = d?.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - read - write);
  return (plain * p.in + read * p.in * 0.1 + write * p.in * 1.25 + (u.outputTokens ?? 0) * p.out) / 1e6;
}
const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
/** This month's use (from the 1st, UTC): what it cost and how many times. */
export async function monthUse(db: DB, sid: string, now = new Date()) {
  const [r] = await db.select({ cost: sql<number>`coalesce(sum(${s.aiUses.cost}), 0)::float8`, n: sql<number>`count(*)::int` }).from(s.aiUses).where(and(eq(s.aiUses.schoolId, sid), gte(s.aiUses.createdAt, monthStart(now))));
  return r;
}
export const recentUses = (db: DB, sid: string, n = 100) => db.select().from(s.aiUses).where(eq(s.aiUses.schoolId, sid)).orderBy(desc(s.aiUses.createdAt)).limit(n);

type Who = { db: DB; sid: string; user: { id: string; name: string }; role: string; school: { aiLimit: number | null }; platform: AiSettings };
/** Before any call: the AI is connected, the school has allowance left this month, and this person isn't asking too fast. */
export async function readyFor(x: Who) {
  if (!aiConnected()) throw new UserError("The AI isn't connected yet. The platform owner needs to set it up.");
  const used = await monthUse(x.db, x.sid);
  if (used.cost >= limitOf(x.school, x.platform)) throw new UserError("Your school has used this month's AI allowance. It starts again on the 1st, or the platform owner can give more.");
  if (!(await underLimit(`ai:${x.user.id}`, 60, 60))) throw new UserError("That is a lot of questions in one hour. Please wait a little and try again.");
  return modelOf(x.platform);
}
export async function recordUse(x: Who, kind: AiKind, asked: string, model: AiModel, usage: Partial<LanguageModelUsage>) {
  await x.db.insert(s.aiUses).values({
    schoolId: x.sid, userId: x.user.id, userName: x.user.name, role: x.role, kind, asked: asked.trim().slice(0, 1000) || "-", model,
    tokensIn: usage.inputTokens ?? 0, tokensOut: usage.outputTokens ?? 0, cost: costOf(model, usage),
  });
}

/** The platform owner's own questions: no school, no allowance (the owner pays for the AI), but the same limit on asking too fast. */
export async function readyForOwner(x: { user: { id: string }; platform: AiSettings }) {
  if (!aiConnected()) throw new UserError("The AI isn't connected yet. Add AI_GATEWAY_API_KEY, or run on Vercel.");
  if (!(await underLimit(`ai:${x.user.id}`, 60, 60))) throw new UserError("That is a lot of questions in one hour. Please wait a little and try again.");
  return modelOf(x.platform);
}
export async function recordOwnerUse(db: DB, user: { id: string; name: string }, asked: string, model: AiModel, usage: Partial<LanguageModelUsage>) {
  await db.insert(s.aiUses).values({
    schoolId: null, userId: user.id, userName: user.name, role: "owner", kind: "platform", asked: asked.trim().slice(0, 1000) || "-", model,
    tokensIn: usage.inputTokens ?? 0, tokensOut: usage.outputTokens ?? 0, cost: costOf(model, usage),
  });
}
/** What the owner's own questions cost this month (from the 1st, UTC). */
export async function ownerMonthUse(db: DB, now = new Date()) {
  const [r] = await db.select({ cost: sql<number>`coalesce(sum(${s.aiUses.cost}), 0)::float8`, n: sql<number>`count(*)::int` }).from(s.aiUses).where(and(isNull(s.aiUses.schoolId), gte(s.aiUses.createdAt, monthStart(now))));
  return r;
}

const LANG_NAME: Record<string, string> = { en: "English", fr: "French", sw: "Swahili" };
/** What every request starts with: where the AI works and how to write. */
export function schoolBrief(x: { school: { name: string; city: string | null; country: string | null; currency: string }; lang: string; today: string }) {
  const where = [x.school.city, x.school.country].filter(Boolean).join(", ");
  return [
    `You work for ${x.school.name}, a school${where ? ` in ${where}` : ""}. Today is ${x.today}. Money is in ${x.school.currency}.`,
    `Write in ${LANG_NAME[x.lang] ?? "English"}, in plain words a busy teacher or school worker understands at once. Use short paragraphs and simple lists that start with "- ". Do not use tables, headings or ** marks.`,
    "Where the school's country has a national curriculum (in Zambia, the Zambia Education Curriculum Framework and ECZ exams), follow it.",
  ].join("\n");
}

/** For server actions the browser calls itself: the answer, or a message the person can read in their language. */
export type AiResult<T> = { ok: true; data: T } | { ok: false; error: string };
export async function aiRun<T>(lang: string, fn: () => Promise<T>): Promise<AiResult<T>> {
  try { return { ok: true, data: await fn() }; } catch (e) {
    const { unstable_rethrow } = await import("next/navigation"); unstable_rethrow(e);
    if (e instanceof UserError) return { ok: false, error: translateMessage(lang, e.message) };
    console.error("AI", e); return { ok: false, error: translateMessage(lang, "The AI didn't answer. Please try again in a moment.") };
  }
}
