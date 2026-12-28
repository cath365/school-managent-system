import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import { UserError, requireOwner } from "@/lib/core";
import { AI_OPTIONS, aiFailure, aiModel, isGroq, readyForOwner, recordOwnerUse } from "@/lib/ai";
import { ownerBrief, platformTools } from "@/lib/ai-platform";
import { ZONE } from "@/lib/revenue";
import { addDays, today as todayIn } from "@/lib/format";

/* The platform owner's assistant: the schools as accounts, rent, commission and how the system is running.
   Only the owner can reach it (requireOwner), and its tools read nothing inside a school. Read only, like the school assistant. */

export const maxDuration = 120;
// Groq's free plan takes at most 8,000 tokens a minute, tool descriptions included, so less of a long conversation goes there
const MAX_TURNS = 24, MAX_CHARS = 40_000, GROQ_CHARS = 12_000;
const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

export async function POST(req: Request) {
  const { db, user, platform } = await requireOwner();
  const say = (text: string, status: number) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  let model; try { model = await readyForOwner({ user, platform }); } catch (e) { if (e instanceof UserError) return say(e.message, 429); throw e; }
  const body = await req.json().catch(() => null) as { messages?: UIMessage[] } | null;
  const all = Array.isArray(body?.messages) ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && Array.isArray(m.parts)) : [];
  let messages = all.slice(-MAX_TURNS); while (messages.length > 1 && JSON.stringify(messages).length > (isGroq(model) ? GROQ_CHARS : MAX_CHARS)) messages = messages.slice(2);
  const last = messages.at(-1); if (!last || last.role !== "user" || !textOf(last).trim()) return say("Write a question first.", 400);
  if (textOf(last).length > 4000) return say("That question is too long. Please make it shorter.", 400);
  const today = todayIn(ZONE);
  const instructions = [ownerBrief(platform, today), `For "this month" use ${today.slice(0, 8)}01 to ${today}; for "the last 30 days" use ${addDays(today, -29)} to ${today}.`].join("\n");
  const asked = textOf(last);
  const result = streamText({
    model: aiModel(model), instructions, messages: await convertToModelMessages(messages), tools: platformTools(db, platform, today, { id: user.id, name: user.name }), stopWhen: isStepCount(8), ...AI_OPTIONS, abortSignal: req.signal,
    onEnd: async ({ totalUsage }) => { await recordOwnerUse(db, user, asked, model, totalUsage).catch((e) => console.error("AI use not recorded", e)); },
    onAbort: async ({ steps }) => { const u = steps.reduce((a, x) => ({ inputTokens: a.inputTokens + (x.usage.inputTokens ?? 0), outputTokens: a.outputTokens + (x.usage.outputTokens ?? 0) }), { inputTokens: 0, outputTokens: 0 }); await recordOwnerUse(db, user, asked, model, u).catch((e) => console.error("AI use not recorded", e)); },
  });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream, sendReasoning: false, onError: (e) => { console.error("AI owner chat", e); return aiFailure(e, true); } }),
  });
}
