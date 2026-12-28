/* Answers in place of Vercel AI Gateway for the tests: node tests/ai-stub.mjs 54520, and start the app with AI_TEST_URL=http://127.0.0.1:54520.
   It speaks the gateway's own wire format (POST /language-model), so the real AI SDK code runs. GET /__asked lists what arrived; POST /__fail makes the next calls fail, POST /__limit answers them as a used-up limit (429).
   Chat: a question about fees calls fees_owed, about today day_summary, about falling behind pupils_at_risk, and for the owner system_health or platform_overview; anything else school_overview; after the tool's result it answers with the numbers it was given. */
import { createServer } from "node:http";
const asked = []; let fail = 0, limit = 0;
const usage = (i, o) => ({ inputTokens: { total: i, noCache: i, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: o, text: o, reasoning: 0 } });
const text = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n"));
const all = (re, s) => [...s.matchAll(re)];

function json(prompt, props) {
  const said = prompt.filter((m) => m.role === "user").map(text).join("\n");
  if (props.includes("questions")) {
    const [, c = "2", w = "1"] = said.match(/Write (\d+) choice questions and (\d+) written/) ?? []; const about = said.match(/What it should cover: (.*)/)?.[1] ?? "numbers";
    return { questions: [
      ...Array.from({ length: Number(c) }, (_, i) => ({ kind: "choice", prompt: `AI question ${i + 1} on ${about}: what is ${i + 2} + ${i + 3}?`, options: [String(2 * i + 4), String(2 * i + 5), String(2 * i + 6), String(2 * i + 7)], answer: 1, points: 2, guide: "" })),
      ...Array.from({ length: Number(w) }, (_, i) => ({ kind: "written", prompt: `AI written question ${i + 1}: explain ${about} in your own words.`, options: [], answer: -1, points: 5, guide: "Names the idea and gives one example." })),
      { kind: "choice", prompt: "A broken question with one option", options: ["only"], answer: 3, points: 2, guide: "" }, // cleaned away by the app
    ] };
  }
  if (props.includes("marks")) return { marks: all(/Question id: (\S+)\nQuestion \((\d+) points\)/g, said).map(([, id, pts]) => ({ id, mark: Number(pts) + 10, why: "Names the main idea but gives no example." })) }; // too high on purpose: the app keeps it to the points
  if (props.includes("comments")) return { comments: [...all(/Pupil id: (\S+)\nFirst name: (\S+)/g, said).map(([, id, name]) => ({ id, comment: `${name} works hard and does well in Mathematics. Next term, read a little every day.` })), { id: "not-a-pupil", comment: "Should be ignored." }] };
  if (props.includes("objectives")) { const topic = said.match(/Topic: (.*)/)?.[1] ?? "the lesson"; return { title: `Lesson: ${topic}`, objectives: `Count to 20\nAdd numbers up to 10`, activities: `- 5 minutes: counting song\n- 20 minutes: adding with beans in pairs\n- 10 minutes: check with three quick questions` }; }
  return {};
}

function chat(prompt, tools) {
  const last = prompt[prompt.length - 1]; const names = (tools ?? []).map((t) => t.name);
  if (last?.role === "tool") {
    const r = last.content.find((c) => c.type === "tool-result"); const v = r?.output?.value ?? {};
    if (r?.toolName === "fees_owed") return { say: `${v.pupils} pupils owe fees, ${v.owed} in all. The most is ${v.list?.[0]?.name ?? "nobody"}.` };
    if (r?.toolName === "day_summary") return { say: `On ${v.day}: ${v.pupilAttendance?.classesMarked ?? 0} of ${v.pupilAttendance?.classesWithPupils ?? 0} classes took attendance, and ${v.feesReceived?.receipts ?? 0} receipts came in.` };
    if (r?.toolName === "pupils_at_risk") return { say: `${v.atRisk} of ${v.pupilsLookedAt} pupils may be falling behind.` };
    if (r?.toolName === "system_health") return { say: `In the last 7 days ${v.last7Days?.emails?.failed ?? 0} emails failed. ${v.notKept}` };
    if (r?.toolName === "platform_overview") return { say: `There are ${v.schools} schools with ${v.activePupils} pupils.` };
    if (r?.toolName === "remind_by_sms" || r?.toolName === "remind_school_by_sms") return { say: v.prepared ? `I prepared a text to ${v.prepared.to} for ${v.prepared.sendsAt}. It goes once you approve it below.` : String(v.error ?? v.ask) };
    if (r?.toolName === "school_overview") return { say: `The school has **${v.pupils} pupils** in ${v.classes?.length} classes.\n- Term now: ${v.termNow?.name ?? "none"}` };
    return { say: `I looked at ${r?.toolName}.` };
  }
  const q = text(last ?? {}).toLowerCase();
  // "text the parent of Amina Njoroge at 2027-01-05T09:00: …" or "text school greenhill at …: …"
  const when = q.match(/ at (\d{4}-\d\d-\d\dt\d\d:\d\d|now)/)?.[1]?.toUpperCase().replace("NOW", "now");
  if (/^text the parent of /.test(q) && names.includes("remind_by_sms")) return { call: "remind_by_sms", input: { to: "parent", name: q.match(/parent of (\w+ \w+)/)?.[1] ?? "", message: "Greenhill Academy: please remember the school fees. Thank you.", sendAt: when ?? "now" } };
  if (/^text school /.test(q) && names.includes("remind_school_by_sms")) return { call: "remind_school_by_sms", input: { school: q.match(/text school (\w+)/)?.[1] ?? "", message: "SchoolDesk: your rent is due on the 1st.", sendAt: when ?? "now" } };
  if (/fee|owe/.test(q) && names.includes("fees_owed")) return { call: "fees_owed", input: {} };
  if (/fail|system/.test(q) && names.includes("system_health")) return { call: "system_health", input: {} };
  if (names.includes("platform_overview")) return { call: "platform_overview", input: {} };
  if (/summar|today/.test(q) && names.includes("day_summary")) return { call: "day_summary", input: {} };
  if (/behind|risk/.test(q) && names.includes("pupils_at_risk")) return { call: "pupils_at_risk", input: {} };
  if (names.includes("school_overview") && !/hello/.test(q)) return { call: "school_overview", input: {} };
  return { say: `Hello. You can see: ${names.join(", ")}.` };
}

createServer((q, r) => {
  let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => {
    const send = (code, x, type = "application/json") => { r.writeHead(code, { "content-type": type }); r.end(typeof x === "string" ? x : JSON.stringify(x)); };
    if (q.url === "/__asked") return send(200, asked); if (q.url === "/__fail") { fail = Number(body) || 1; return send(200, {}); } if (q.url === "/__limit") { limit = Number(body) || 1; return send(200, {}); }
    if (q.url !== "/language-model" || q.method !== "POST") return send(404, { error: { message: "not here", type: "not_found" } });
    const a = JSON.parse(body); const model = q.headers["ai-language-model-id"]; const streaming = q.headers["ai-language-model-streaming"] === "true";
    asked.push({ model, streaming, auth: q.headers.authorization, system: a.prompt.filter((m) => m.role === "system").map(text).join("\n"), user: a.prompt.filter((m) => m.role === "user").map(text).join("\n"), tools: (a.tools ?? []).map((t) => t.name), format: a.responseFormat?.type ?? "text", providerOptions: a.providerOptions });
    if (limit > 0) { limit--; return send(429, { error: { message: "Rate limit reached for model on tokens per day", type: "rate_limit_exceeded" } }); }
    if (fail > 0) { fail--; return send(500, { error: { message: "The stub was told to fail", type: "internal_server_error" } }); }
    if (!streaming) {
      const out = a.responseFormat?.type === "json" ? JSON.stringify(json(a.prompt, Object.keys(a.responseFormat.schema?.properties ?? {}))) : "Plain answer.";
      return send(200, { content: [{ type: "text", text: out }], finishReason: { unified: "stop", raw: "stop" }, usage: usage(1200, 800), warnings: [] });
    }
    const step = chat(a.prompt, a.tools); r.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const part = (x) => r.write(`data: ${JSON.stringify(x)}\n\n`);
    if (step.call) { part({ type: "tool-call", toolCallId: `call_${asked.length}`, toolName: step.call, input: JSON.stringify(step.input) }); part({ type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage: usage(2000, 40) }); return r.end(); }
    part({ type: "text-start", id: "t1" }); for (const w of step.say.match(/\S+\s*/g) ?? []) part({ type: "text-delta", id: "t1", delta: w }); part({ type: "text-end", id: "t1" });
    part({ type: "finish", finishReason: { unified: "stop", raw: "end_turn" }, usage: usage(2500, 120) }); r.end();
  });
}).listen(Number(process.argv[2] ?? 54520), "127.0.0.1");
