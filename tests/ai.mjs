/* The AI assistant and the teacher tools. Needs fresh demo data, and the app started with AI_TEST_URL=http://127.0.0.1:54520 next to tests/ai-stub.mjs:
   node tests/ai.mjs http://localhost:3330 http://127.0.0.1:54520 */
import { chromium } from "playwright-core";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 500)); };
const person = async (login) => {
  const c = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await c.newPage(); p.setDefaultTimeout(30000);
  p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
const go = async (p, x) => { await p.goto(base + x); await p.waitForLoadState("networkidle"); };
const asked = () => fetch(stub + "/__asked").then((r) => r.json()); const lastAsked = async () => (await asked()).at(-1);
const note = async (p, sel = "main") => { const n = p.locator(`${sel} .note.good, ${sel} .note.bad`).first(); await n.waitFor(); return (await n.innerText()).trim(); };
// Asks the assistant and waits for the whole answer
const chat = async (p, q) => {
  await p.fill("#ai-input", q); await p.press("#ai-input", "Enter");
  await p.waitForFunction(() => ["ready", "error"].includes(document.querySelector("#ai-chat")?.getAttribute("data-status") ?? "") && document.querySelectorAll(".ai-msg").length > 0, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(300); const all = p.locator(".ai-msg.ai-assistant"); return (await all.count()) ? (await all.last().innerText()).trim() : "";
};

// ---- The assistant answers from the school's own records
const admin = await person("admin@demo.local"); await go(admin, "/app"); ok("the menu has the AI assistant", await admin.locator("nav a[href='/app/assistant']").count() >= 1);
await go(admin, "/app/assistant"); ok("no allowance clutter while plenty is left, and the use page is a button", await admin.locator("#ai-allowance").count() === 0 && await admin.locator("a[href='/app/assistant/usage']").count() >= 1 && !/never sends or changes|Enter sends/.test(await admin.innerText("main")), await admin.innerText("main"));
ok("questions to start with", await admin.locator(".ai-starters button").count() >= 3);
let said = await chat(admin, "Who owes fees?");
ok("the AI looks at the fees and answers with them", /\d+ pupils owe fees, [\d.]+ in all\. The most is \w+ \w+\./.test(said), said);
ok("it shows what it looked at", await admin.locator(".ai-tool[data-tool=fees_owed]").count() === 1, await admin.innerText("#ai-chat"));
let a = await lastAsked(); const calls = (await asked()).filter((x) => x.streaming);
ok("two steps: the question, then the tool's result", calls.length === 2 && calls[1].tools.includes("fees_owed"), JSON.stringify(calls.map((x) => x.tools)));
ok("with the default model, the school's name and no prompt training", a.model === "anthropic/claude-opus-5.6" && /Greenhill Academy/.test(a.system) && a.providerOptions?.gateway?.disallowPromptTraining === true, JSON.stringify(a).slice(0, 400));
const DEPARTMENTS = ["day_summary", "things_to_check", "student_record", "pupils_at_risk", "admissions", "money_compare", "fee_collection", "expenses_summary", "finance_alerts", "purchasing", "compare_classes", "teaching_materials", "calendar", "staff_report", "inventory"];
ok("the admin's assistant may look at everything", ["school_overview", "find_students", "attendance", "fees_owed", "money_totals", "exam_results", "staff_list", ...DEPARTMENTS].every((t) => a.tools.includes(t)), a.tools.join());
said = await chat(admin, "How big is the school?"); ok("a second question keeps the conversation", /The school has \d+ pupils in 6 classes/.test(said) && await admin.locator(".ai-msg.ai-user").count() === 2, said);
ok("bold and lists show as such, not as marks", await admin.locator(".ai-msg.ai-assistant").last().locator("b, strong").count() === 1 && await admin.locator(".ai-msg.ai-assistant").last().locator("li").count() === 1 && !said.includes("**"), await admin.locator(".ai-msg.ai-assistant").last().innerHTML());
await admin.getByRole("button", { name: "New conversation" }).click(); ok("a new conversation starts empty", await admin.locator(".ai-msg").count() === 0);
said = await chat(admin, "Summarise today at the school."); ok("the day's summary comes from the records", /classes took attendance, and \d+ receipts came in\./.test(said), said);
ok("it says it looked at the day", /the day at the school/.test(await admin.locator(".ai-tool[data-tool=day_summary]").innerText().catch(() => "")), await admin.innerText("#ai-chat"));
ok("the assistant is told reports are drafts and advice leaves the decision to the person", /leave the decision to the person/.test((await lastAsked()).system) && /must read and change before using/.test((await lastAsked()).system));
await admin.getByRole("button", { name: "New conversation" }).click();

// ---- Every use is counted
await go(admin, "/app/assistant/usage"); let use = await admin.innerText("main");
ok("the usage page lists each question with who asked and the cost", /Who owes fees\?/.test(use) && /How big is the school\?/.test(use) && /Grace Mwangi/.test(use) && /US\$0\.0\d\d/.test(use), use.slice(0, 600));
ok("the allowance has moved", !/used: 0%/.test(await admin.innerText("#ai-allowance")), await admin.innerText("#ai-allowance"));

// ---- What each role's assistant may look at
const teacher = await person("teacher@demo.local"); await go(teacher, "/app/assistant"); said = await chat(teacher, "How many pupils are there?"); a = await lastAsked();
ok("a teacher gets answers", /The school has \d+ pupils/.test(said), said);
ok("a teacher's assistant can't see fees, money or staff", a.tools.includes("exam_results") && a.tools.includes("attendance") && !a.tools.some((t) => ["fees_owed", "money_totals", "staff_list"].includes(t)), a.tools.join());
ok("a teacher gets the teaching departments, not the office's", ["student_record", "pupils_at_risk", "compare_classes", "teaching_materials", "calendar"].every((t) => a.tools.includes(t)) && !a.tools.some((t) => ["day_summary", "things_to_check", "fee_collection", "finance_alerts", "staff_report", "inventory", "admissions"].includes(t)), a.tools.join());
said = await chat(teacher, "Which of my pupils may be falling behind?"); ok("a teacher sees which of their pupils may be falling behind", /\d+ of \d+ pupils may be falling behind\./.test(said), said);
await teacher.getByRole("button", { name: "New conversation" }).click();
ok("and is told it works for a teacher", /teacher/i.test(a.system), a.system.slice(0, 600));
const acc = await person("accountant@demo.local"); await go(acc, "/app/assistant"); said = await chat(acc, "Which families owe?"); a = await lastAsked();
ok("an accountant's assistant sees fees and money, not marks or attendance", /pupils owe fees/.test(said) && a.tools.includes("money_totals") && !a.tools.some((t) => ["exam_results", "attendance", "staff_list"].includes(t)), `${said} ${a.tools.join()}`);
ok("and the money departments and inventory, not pupils at risk or staff", ["money_compare", "fee_collection", "expenses_summary", "finance_alerts", "purchasing", "inventory"].every((t) => a.tools.includes(t)) && !a.tools.some((t) => ["pupils_at_risk", "compare_classes", "staff_report", "day_summary"].includes(t)), a.tools.join());
const prop = await person("proprietor@demo.local"); await go(prop, "/app/assistant"); said = await chat(prop, "hello"); a = await lastAsked();
ok("the proprietor's assistant sees totals, not pupils' names", a.tools.includes("money_totals") && !a.tools.includes("find_students") && !a.tools.includes("fees_owed"), a.tools.join());
ok("the proprietor can compare periods and see money alerts, and nothing about pupils or staff", ["money_compare", "fee_collection", "finance_alerts", "purchasing"].every((t) => a.tools.includes(t)) && !a.tools.some((t) => ["student_record", "pupils_at_risk", "admissions", "staff_report", "inventory", "calendar", "day_summary"].includes(t)), a.tools.join());
for (const login of ["parent@demo.local", "0001@greenhill-academy"]) {
  const p = await person(login); await go(p, "/app/assistant"); ok(`${login} can't open the assistant`, /can't open this page|not allowed|denied/i.test(await p.innerText("body")) || /denied/.test(p.url()), p.url());
  const r = await p.request.post(base + "/app/assistant/chat", { data: { messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Who owes fees?" }] }] } }); ok(`${login} can't ask it directly`, r.status() !== 200 || !/owe fees/.test(await r.text()), r.status());
  await p.context().close();
}
await go(teacher, "/app/assistant/usage"); ok("a teacher can't see the school's AI use", /can't open this page|not allowed|denied/i.test(await teacher.innerText("body")) || /denied/.test(teacher.url()));

// ---- Lesson plans
await go(teacher, "/app/assistant/lesson"); await teacher.selectOption("#al-class", { label: "Grade 1" }); await teacher.selectOption("#al-subject", { label: "Mathematics" }); await teacher.fill("#al-topic", "Adding to 10");
await teacher.getByRole("button", { name: "Write the lesson plan" }).click(); await teacher.locator("#al-title").waitFor();
ok("the AI drafts the plan in boxes the teacher can change", (await teacher.inputValue("#al-title")) === "Lesson: Adding to 10" && /beans/.test(await teacher.inputValue("#al-activities")));
a = await lastAsked(); ok("it was told the class, subject, topic and length", /Class: Grade 1/.test(a.user) && /Subject: Mathematics/.test(a.user) && /Topic: Adding to 10/.test(a.user) && /Length: 40 minutes/.test(a.user) && a.format === "json", a.user);
ok("a teacher only plans for their own classes", (await teacher.locator("#al-class option").allInnerTexts()).every((x) => /^Grade \d$/.test(x)));
await teacher.fill("#al-title", "Adding to 10 with beans"); await teacher.locator("#ai-lesson form:has([name=title]) button.primary").click(); let msg = await note(teacher, "#ai-lesson");
ok("the teacher saves it", msg === "Lesson plan saved. You will find it in Lesson plans.", msg);
await go(teacher, "/app/lesson-plans"); ok("it is in Lesson plans", /Adding to 10 with beans/.test(await teacher.innerText("main")));

// ---- Exam questions, before anyone has written the exam
await go(teacher, "/app/online-exams"); const quiz = new URL(await teacher.locator("main a[href*='/online-exams/']", { hasText: "Numbers quiz" }).first().getAttribute("href"), base).pathname.split("/")[3];
await go(teacher, `/app/online-exams/${quiz}/questions`); ok("the questions page offers AI questions", await teacher.locator("#ai-questions").count() === 1);
await teacher.fill("#aq-topic", "adding small numbers"); await teacher.fill("#aq-choice", "2"); await teacher.fill("#aq-written", "1"); await teacher.getByRole("button", { name: "Write the questions" }).click();
await teacher.locator("[data-draft]").first().waitFor(); ok("the drafts show, the broken one left out", await teacher.locator("[data-draft=choice]").count() === 2 && await teacher.locator("[data-draft=written]").count() === 1, await teacher.innerText("#ai-questions"));
a = await lastAsked(); ok("the AI was told what the exam has already", /What is 7 \+ 5\?/.test(a.user) && /Write 2 choice questions and 1 written questions/.test(a.user), a.user);
await teacher.locator("[data-draft=choice] input[type=checkbox]").first().uncheck(); await teacher.getByRole("button", { name: "Add the ticked questions" }).click(); msg = await note(teacher, "#ai-questions");
ok("the teacher adds the ones they chose", msg === "2 questions added.", msg);
await teacher.waitForTimeout(800); let page = await teacher.innerText("main"); ok("they are on the exam", /AI question 2 on adding small numbers/.test(page) && /AI written question 1/.test(page) && !/AI question 1 on/.test(page), page.slice(0, 1200));

// ---- A student writes the exam; the AI suggests the mark
const student = await person("0001@greenhill-academy"); await go(student, `/app/online-exams/${quiz}/take`); await student.getByRole("button", { name: "Start the exam" }).click(); await student.locator("textarea[name^=w_]").waitFor();
await student.fill("textarea[name^=w_]", "Adding means putting two groups together and counting them all."); await student.getByRole("button", { name: "Hand in my answers" }).click(); await student.waitForLoadState("networkidle"); await student.waitForTimeout(1000);
const studentName = (await student.locator(".who, header").first().innerText().catch(() => "")).trim();
await go(teacher, `/app/online-exams/${quiz}/questions`); await go(teacher, new URL(await teacher.locator("main a[href*='/attempts/']").first().getAttribute("href"), base).pathname);
ok("the attempt page offers AI marks", await teacher.locator("#ai-marks").count() === 1); await teacher.getByRole("button", { name: "Suggest marks with AI" }).click(); msg = await note(teacher, "#ai-marks");
const box = teacher.locator("main input[id^=m_]").first(); ok("the mark is filled in, never above the question's points", (await box.inputValue()) === "5", await box.inputValue());
ok("with why, for the teacher", /Names the main idea but gives no example/.test(await teacher.locator(".ai-why").first().innerText()));
a = await lastAsked(); ok("the AI saw the answer and the guide, not who wrote it", /Adding means putting two groups together/.test(a.user) && /Names the idea and gives one example/.test(a.user) && !/0001|greenhill/i.test(a.user), a.user);
await box.fill("4"); await teacher.locator("form:has([name=attempt]) button.primary").click(); ok("the teacher saves the mark", await teacher.getByText(/The result is ready/).first().waitFor({ timeout: 15000 }).then(() => true, () => false), await teacher.innerText("main"));

// ---- Report card comments for a whole class
await go(teacher, "/app/report-cards"); const link = teacher.locator("main a", { hasText: "Comments for the whole class" }); ok("report cards link to class comments", await link.count() === 1);
await go(teacher, new URL(await link.getAttribute("href"), base).pathname + new URL(await link.getAttribute("href"), base).search);
const boxes = teacher.locator("textarea[data-pupil]"); const n = await boxes.count(); const had = (await boxes.evaluateAll((x) => x.filter((t) => t.value.trim()).length));
ok("every pupil has a box, some written already", n >= 8 && had >= 1 && had < n, `${n} boxes, ${had} written`);
const kept = () => boxes.evaluateAll((x) => x.map((t) => t.value).filter((v) => v.trim() && !/works hard and does well/.test(v))); const before = await kept(); await teacher.getByRole("button", { name: "Write the empty comments with AI" }).click(); msg = await note(teacher, "#ai-comments");
ok("the AI writes only the empty ones", msg.startsWith(`${n - had} comments written.`) && JSON.stringify(await kept()) === JSON.stringify(before) && before.length === had, msg);
const filled = await boxes.evaluateAll((x) => x.filter((t) => /works hard and does well in Mathematics/.test(t.value)).length); ok("each in the pupil's name", filled === n - had, String(filled));
a = await lastAsked(); ok("the AI got first names and results, no more", /First name: \S+/.test(a.user) && !/Last name|Admission|@/.test(a.user) && (a.user.match(/Pupil id:/g) ?? []).length === n - had, a.user.slice(0, 600));
await teacher.locator("main form:has(textarea[data-pupil]) button.primary").click(); msg = await note(teacher, "main form:has(textarea[data-pupil])").catch(() => note(teacher)); ok("the teacher saves the comments", /saved/i.test(msg), msg);
await teacher.reload(); await teacher.waitForLoadState("networkidle"); ok("they are kept", (await boxes.evaluateAll((x) => x.filter((t) => t.value.trim()).length)) === n);

// ---- The owner: model, allowance, and what each school used
const owner = await person("owner@demo.local"); await go(owner, "/platform/settings"); ok("the owner sees this month's use by school", /This month: US\$[\d.]+ across 1 school/.test(await owner.innerText("#ai")), await owner.innerText("#ai"));
await owner.selectOption("#ai select[name=model]", "anthropic/claude-haiku-5.5"); await owner.locator("#ai button.primary, #ai button").last().click(); msg = await note(owner, "#ai"); ok("the owner chooses a cheaper model", msg === "AI settings saved.", msg);
await go(teacher, "/app/assistant"); await chat(teacher, "How many classes?"); ok("schools then use it", (await lastAsked()).model === "anthropic/claude-haiku-5.5");
await owner.click("#ai a"); await owner.waitForLoadState("networkidle"); const sch = owner.locator("section#ai"); ok("the school's page shows its use", /This month: US\$[\d.]+ used in \d+ uses, of US\$5\.00/.test(await sch.innerText()), await sch.innerText());
await sch.locator("[name=aiLimit]").fill("0"); await sch.locator("button").click(); msg = await note(owner, "section#ai"); ok("the owner stops this school's AI", msg === "AI allowance saved.", msg);
await go(admin, "/app/assistant"); said = await chat(admin, "Who owes fees?"); const err = await admin.locator("#ai-error").innerText().catch(() => "");
ok("with the allowance used, the school is told plainly", /used this month's AI allowance/.test(err), `${err} | ${said}`);
await go(teacher, "/app/assistant/lesson"); await teacher.fill("#al-topic", "Shapes"); await teacher.getByRole("button", { name: "Write the lesson plan" }).click(); msg = await note(teacher, "#ai-lesson"); ok("and so are the teacher tools", /used this month's AI allowance/.test(msg), msg);
await go(owner, owner.url().replace(base, "")); await owner.locator("section#ai [name=aiLimit]").fill(""); await owner.locator("section#ai button").click(); await note(owner, "section#ai");

// ---- When the AI fails
await fetch(stub + "/__fail", { method: "POST", body: "3" }); /* the first try and the AI SDK's two retries */ await go(admin, "/app/assistant"); await chat(admin, "Who owes fees?"); const e2 = await admin.locator("#ai-error").innerText().catch(() => "");
ok("a failure gives a plain message and a way to try again", /The AI didn't answer/.test(e2) && await admin.getByRole("button", { name: "Try again" }).count() === 1, e2);
await admin.getByRole("button", { name: "Try again" }).click(); await admin.waitForFunction(() => document.querySelector("#ai-chat")?.getAttribute("data-status") === "ready", null, { timeout: 30000 }).catch(() => {});
ok("trying again works", /pupils owe fees/.test(await admin.locator(".ai-msg.ai-assistant").last().innerText().catch(() => "")));

// ---- The owner's own assistant: schools as accounts, apart from any school
await go(owner, "/platform"); ok("the owner's menu has the AI assistant", await owner.locator("nav a[href='/platform/assistant']").count() === 1);
await go(owner, "/platform/assistant"); ok("it shows the owner's own use this month", /Your own questions this month: 0, costing US\$0\.00/.test(await owner.innerText("#ai-owner-use").catch(() => "")), await owner.innerText("main"));
said = await chat(owner, "Is anything in the system failing?"); a = await lastAsked();
ok("the owner's assistant looks at how the system is running, and says what it can't see", /\d+ emails failed\. Server speed, errors and up-time are not recorded in the app/.test(said), said);
ok("it has only the platform tools", JSON.stringify([...a.tools].sort()) === JSON.stringify(["commission_income", "platform_overview", "remind_school_by_sms", "rent_income", "school_lookup", "system_health"]), a.tools.join());
ok("it is told it works for the platform owner and never sees pupils", /helping the platform owner/.test(a.system) && /never pupils, parents or staff/.test(a.system) && !/Greenhill/.test(a.system), a.system.slice(0, 500));
said = await chat(owner, "How many schools?"); ok("the conversation goes on", /There are \d+ schools with \d+ pupils\./.test(said), said);
await go(owner, "/platform/assistant"); ok("the owner's own questions are counted", /Your own questions this month: 2, costing US\$0\.\d\d/.test(await owner.innerText("#ai-owner-use")), await owner.innerText("#ai-owner-use"));
await go(owner, "/platform/settings"); ok("and not as a school's", /across 1 school\b/.test(await owner.innerText("#ai")), await owner.innerText("#ai"));
const asSchool = await admin.request.post(base + "/platform/assistant/chat", { data: { messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "How many schools?" }] }] }, maxRedirects: 0 });
ok("a school's admin can't use the owner's assistant", asSchool.status() !== 200 || !/schools with/.test(await asSchool.text()), String(asSchool.status()));

// ---- Groq: the owner picks a free model; a used-up limit is said plainly
await go(owner, "/platform/settings"); await owner.selectOption("#ai select[name=model]", "groq/openai/gpt-oss-120b"); await owner.locator("#ai button.primary, #ai button").last().click(); msg = await note(owner, "#ai");
ok("the owner chooses Groq", msg === "AI settings saved.", msg); await go(owner, "/platform/settings"); ok("and is told about Groq's free plan", /about 100 AI requests a day/.test(await owner.innerText("#ai-groq").catch(() => "")), await owner.innerText("#ai"));
await go(admin, "/app/assistant"); said = await chat(admin, "Who owes fees?"); a = await lastAsked();
ok("schools then ask Groq, with its settings", a.model === "groq/openai/gpt-oss-120b" && a.providerOptions?.groq?.reasoningEffort === "low" && /pupils owe fees/.test(said), JSON.stringify(a.providerOptions) + said);
await fetch(stub + "/__limit", { method: "POST", body: "3" }); await admin.getByRole("button", { name: "New conversation" }).click(); await chat(admin, "Who owes fees?"); const e3 = await admin.locator("#ai-error").innerText().catch(() => "");
ok("when the limit is used up, people are told to try again later", /reached its limit for now/.test(e3), e3);
await fetch(stub + "/__limit", { method: "POST", body: "3" }); await go(teacher, "/app/assistant/lesson"); await teacher.selectOption("#al-class", { label: "Grade 1" }); await teacher.selectOption("#al-subject", { label: "Mathematics" }); await teacher.fill("#al-topic", "Shapes"); await teacher.getByRole("button", { name: "Write the lesson plan" }).click(); msg = await note(teacher, "#ai-lesson");
ok("and so are teachers in the teacher tools", /reached its limit for now/.test(msg), msg);
// ---- The owner's own OpenAI key: OpenAI keeps nothing
await go(owner, "/platform/settings"); await owner.selectOption("#ai select[name=model]", "openai-direct/gpt-6.2-sol"); await owner.locator("#ai button.primary, #ai button").last().click(); msg = await note(owner, "#ai"); ok("the owner chooses their own OpenAI key", msg === "AI settings saved.", msg);
await go(owner, "/platform/settings"); ok("and is told it is paid from their OpenAI credit", /paid from your OpenAI API credit/.test(await owner.innerText("#ai-openai").catch(() => "")), await owner.innerText("#ai"));
await go(admin, "/app/assistant"); said = await chat(admin, "Who owes fees?"); a = await lastAsked();
ok("schools then ask OpenAI, which is told to store nothing", a.model === "openai-direct/gpt-6.2-sol" && a.providerOptions?.openai?.store === false && /pupils owe fees/.test(said), JSON.stringify(a.providerOptions) + said);
await go(owner, "/platform/settings"); await owner.selectOption("#ai select[name=model]", "anthropic/claude-haiku-5.5"); await owner.locator("#ai button.primary, #ai button").last().click(); await note(owner, "#ai");

// ---- A text the AI prepares goes only once the person approves it
await go(admin, "/app/assistant"); said = await chat(admin, "Text the parent of Amina Njoroge at now: fees"); const card = admin.locator(".ai-text-card").last();
ok("the AI prepares a text and shows a card; nothing is sent", await card.count() === 1 && (await card.getAttribute("data-status")) === "proposed" && /Not sent yet/.test(await card.innerText()) && /goes once you approve/.test(said), `${said} | ${await admin.innerText("#ai-chat")}`);
ok("the card shows who, the end of the number and the words", /Isaac Njoroge/.test(await card.innerText()) && /…\d{3}/.test(await card.innerText()) && /remember the school fees/.test(await card.innerText()) && !/\+000\d{9}/.test(await card.innerText()), await card.innerText());
await card.getByRole("button", { name: "Approve and send" }).click(); await card.locator(".note.bad").waitFor({ timeout: 15000 }).catch(() => {});
ok("with no SMS left, approving says so and nothing goes", /Not enough SMS/.test(await card.innerText()) && (await card.getAttribute("data-status")) === "proposed", await card.innerText());
await card.getByRole("button", { name: "Cancel" }).click(); await admin.waitForFunction(() => [...document.querySelectorAll(".ai-text-card")].at(-1)?.getAttribute("data-status") === "cancelled", null, { timeout: 15000 }).catch(() => {});
ok("cancelling it sends nothing", /Cancelled\. Nothing was sent\./.test(await card.innerText()), await card.innerText());
await go(admin, "/app/sms"); ok("and nothing waits on the SMS page", await admin.locator("#later").count() === 0 && !/remember the school fees/.test(await admin.innerText("main")), await admin.innerText("main").then((x) => x.slice(0, 300)));
await go(teacher, "/app/assistant"); await chat(teacher, "How many classes?"); a = await lastAsked();
ok("a teacher's assistant can't prepare texts, but sees homework and the timetable", !a.tools.includes("remind_by_sms") && a.tools.includes("homework") && a.tools.includes("timetable"), a.tools.join(", "));
await go(prop, "/app/assistant"); said = await chat(prop, "Text the parent of Amina Njoroge at now: fees"); const pc = prop.locator(".ai-text-card").last();
ok("the proprietor can prepare a text too", await pc.count() === 1 && /Isaac Njoroge/.test(await pc.innerText()), `${said} | ${await prop.innerText("#ai-chat")}`);
await pc.getByRole("button", { name: "Approve and send" }).click(); await pc.locator(".note.bad").waitFor({ timeout: 15000 }).catch(() => {}); ok("and is held to the school's SMS too", /Not enough SMS/.test(await pc.innerText()), await pc.innerText());
await pc.getByRole("button", { name: "Cancel" }).click(); await prop.waitForTimeout(800);
const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) + "t09:00";
await go(owner, "/platform/assistant"); said = await chat(owner, `Text school greenhill at ${soon}: rent`); const oc = owner.locator(".ai-text-card").last();
ok("the owner's AI prepares a text to a school", await oc.count() === 1 && /Greenhill Academy/.test(await oc.innerText()) && /your rent is due/.test(await oc.innerText()), `${said} | ${await owner.innerText("#ai-chat")}`);
await oc.getByRole("button", { name: "Approve and send" }).click();
ok("approved, it waits for its time", await oc.getByText(/Approved\. It will be sent on/).waitFor({ timeout: 15000 }).then(() => true, () => false), await oc.innerText());
await go(owner, "/platform/sms"); ok("Text schools lists it, to cancel", /your rent is due/.test(await owner.locator("#later").innerText().catch(() => "")), await owner.innerText("main").then((x) => x.slice(0, 400)));
await owner.locator("#later button").first().click(); await owner.waitForTimeout(1500); await go(owner, "/platform/sms"); ok("cancelled there, it is gone", await owner.locator("#later").count() === 0);

// ---- In French
await teacher.context().addCookies([{ name: "lang", value: "fr", url: base }]); await go(teacher, "/app/assistant"); ok("the page is in French", !/Ask a question or ask for a draft/.test(await teacher.innerText("main")), await teacher.innerText("main"));
await chat(teacher, "Combien d'élèves ?"); ok("the AI is asked to write in the person's language", /Write in French/.test((await lastAsked()).system));

await b.close(); console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
