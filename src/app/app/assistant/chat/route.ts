import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import { UserError, requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { AI_OPTIONS, aiModel, readyFor, recordUse, schoolBrief } from "@/lib/ai";
import { dateHints, staffTools, toolCtx } from "@/lib/ai-tools";
import { translateMessage } from "@/lib/i18n";
import { ROLE_LABEL } from "@/lib/access";

/* The staff assistant. The browser sends the conversation; the answer streams back as it is written.
   Read only: it looks things up with lib/ai-tools.ts and drafts text, and a person does anything that changes records or reaches families. */

export const maxDuration = 120;
const MAX_TURNS = 24, MAX_CHARS = 40_000;
const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

export async function POST(req: Request) {
  const ctx = await requireSchool(guard("assistant"));
  const say = (text: string, status: number) => new Response(translateMessage(ctx.lang, text), { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  let model; try { model = await readyFor(ctx); } catch (e) { if (e instanceof UserError) return say(e.message, 429); throw e; }
  const body = await req.json().catch(() => null) as { messages?: UIMessage[] } | null;
  const all = Array.isArray(body?.messages) ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && Array.isArray(m.parts)) : [];
  // Only the latest part of a long conversation goes, so a question never grows too big or too dear
  let messages = all.slice(-MAX_TURNS); while (messages.length > 1 && JSON.stringify(messages).length > MAX_CHARS) messages = messages.slice(2);
  const last = messages.at(-1); if (!last || last.role !== "user" || !textOf(last).trim()) return say("Write a question first.", 400);
  if (textOf(last).length > 4000) return say("That question is too long. Please make it shorter.", 400);
  const tc = await toolCtx(ctx); const { weekAgo, monthStart } = dateHints(ctx.today);
  const instructions = [
    schoolBrief(ctx),
    `You are the school's assistant. You are helping ${ctx.user.name}, who is the ${ROLE_LABEL[ctx.role] ?? ctx.role}.`,
    "Use the tools to look up the school's own records before you answer a question about them, and say what the numbers come from. Never make up names or numbers. If a tool can't tell you something, say so plainly and say which page of the app shows it.",
    `For "this week" use ${weekAgo} to ${ctx.today}; for "this month" use ${monthStart} to ${ctx.today}.`,
    "You can draft letters, SMS messages, notices, lesson ideas and reports. You can't send anything or change any record: say the person can copy your draft and send it from the app. Keep an SMS under 160 characters.",
    tc.classIds ? "This person is a teacher: the tools only show their own classes." : "",
    ctx.role === "proprietor" ? "This person is the proprietor: they see the school's money, but not pupils' records." : "",
  ].filter(Boolean).join("\n");
  const asked = textOf(last);
  const result = streamText({
    model: aiModel(model), instructions, messages: await convertToModelMessages(messages), tools: staffTools(tc), stopWhen: isStepCount(6), ...AI_OPTIONS, abortSignal: req.signal,
    onEnd: async ({ totalUsage }) => { await recordUse(ctx, "chat", asked, model, totalUsage).catch((e) => console.error("AI use not recorded", e)); },
    // Stopped by the person: the steps that finished still cost money
    onAbort: async ({ steps }) => { const u = steps.reduce((a, x) => ({ inputTokens: a.inputTokens + (x.usage.inputTokens ?? 0), outputTokens: a.outputTokens + (x.usage.outputTokens ?? 0) }), { inputTokens: 0, outputTokens: 0 }); await recordUse(ctx, "chat", asked, model, u).catch((e) => console.error("AI use not recorded", e)); },
  });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream, sendReasoning: false, onError: (e) => { console.error("AI chat", e); return translateMessage(ctx.lang, "The AI didn't answer. Please try again in a moment."); } }),
  });
}
