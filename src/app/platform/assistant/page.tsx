import { Assistant, type ChatWords } from "@/components/assistant";
import { Head } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { aiConnected, isGroq, isOpenAiDirect, modelOf, ownerMonthUse } from "@/lib/ai";
import { PLATFORM_TOOL_LABELS } from "@/lib/ai-platform";
export const metadata = { title: "AI assistant" };

/* The owner's own assistant, apart from the schools' one: it sees the schools as accounts, never what is inside them. */
export default async function Page() {
  const { db, platform: p } = await requireOwner(); const used = await ownerMonthUse(db);
  const words: ChatWords = {
    ask: "Ask about your schools, subscriptions, revenue or how the system is running", send: "Send", stop: "Stop", again: "Try again", fresh: "New conversation", copy: "Copy", copied: "Copied",
    you: "You", ai: "Assistant", thinking: "Looking it up…", looked: "Looked at", failed: "The AI didn't answer. Please try again in a moment.",
    check: "Check numbers on their pages before acting on them.", hello: "What would you like to know?", slow: "Still working. On Groq's free plan an answer can take about a minute.", tools: PLATFORM_TOOL_LABELS,
    text: { title: "Text to send", to: "To", when: "When (Lusaka)", approve: "Approve and send", cancel: "Cancel", approved: "Approved. It will be sent on {when}.", sent: "Sent.", cancelled: "Cancelled. Nothing was sent.", failed: "It could not be sent. See Text schools.", notYet: "Not sent yet. Check the school and the words, then approve." },
  };
  const starters = ["How is the platform doing this month?", "Which trials end soon, and which schools haven't signed in lately?", "Compare rent and commission this month with last month.", "Is anything in the system failing?", "Text a school on the 1st at 9:00 that its rent is due."];
  return <><Head title="AI assistant" />
    {!aiConnected(modelOf(p)) ? <p className="note warn">{isGroq(modelOf(p)) ? "The chosen model is on Groq, and GROQ_API_KEY isn't set. Make a free key at console.groq.com under API Keys, add it on Vercel as GROQ_API_KEY, and redeploy." : isOpenAiDirect(modelOf(p)) ? "The chosen model uses your own OpenAI key, and OPENAI_API_KEY isn't set. Make a key at platform.openai.com under API keys (it needs API credit there, not a ChatGPT subscription), add it on Vercel as OPENAI_API_KEY, and redeploy." : "Not connected. On Vercel it works by itself through Vercel AI Gateway, billed to your Vercel team. Elsewhere, add AI_GATEWAY_API_KEY."}</p> : <>
      <p className="small muted" id="ai-owner-use">Your own questions this month: {used.n}, costing US${used.cost.toFixed(2)}. Schools' use is under Settings → AI assistant.</p>
      <section className="card"><Assistant api="/platform/assistant/chat" texts="/platform/assistant/texts" w={words} starters={starters} /></section></>}</>;
}
