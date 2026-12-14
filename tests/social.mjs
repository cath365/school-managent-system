/* Signing up and in with Google and Facebook, against tests/social-stub.mjs.
   Needs fresh demo data: node tests/social.mjs http://localhost:3230 http://127.0.0.1:54400 */
import { chromium } from "playwright-core";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const next = (x) => fetch(stub + "/__next", { method: "POST", body: JSON.stringify(x) });
const person = async () => { const p = await (await b.newContext()).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const path = (p) => new URL(p.url()).pathname + new URL(p.url()).search; const main = (p) => p.innerText("main");
const press = async (p, name) => { await p.locator("a.social", { hasText: name }).click(); await p.waitForLoadState("networkidle"); };
const login = async (p, who, pw = "demo1234") => { await p.fill("[name=login]", who); await p.fill("[name=password]", pw); await p.click("form button.primary"); };

const ann = { sub: "g-1", email: "Ann@New.Test", email_verified: true, name: "Ann Phiri" }; let p = await person();
await next(ann); await go(p, "/signup"); ok("both buttons are offered", await p.locator("a.social").count() === 2); await press(p, "Google");
ok("someone new goes to the sign-up form", path(p) === "/signup?social=new", p.url());
ok("name and email are filled in, with no password", await p.inputValue("[name=name]") === "Ann Phiri" && await p.inputValue("[name=email]") === "ann@new.test" && await p.locator("[name=password]").count() === 0);
await p.evaluate(() => { document.querySelector("[name=email]").value = "victim@x.test"; }); await p.fill("[name=school_name]", "Ann's School"); await p.fill("[name=phone]", "0966 100 200"); await p.selectOption("[name=currency]", "ZMW"); await p.click("form button.primary"); await p.waitForURL(/\/app$/);
await go(p, "/app/account"); let t = await main(p); ok("the school is made with Google's own email", t.includes("ann@new.test") && !t.includes("victim@x.test"), t); ok("it offers to choose a password", t.includes("Choose a password") && !t.includes("Current password") && !t.includes("Disconnect"));
await go(p, "/app"); ok("the dashboard opens", !/went wrong/i.test(await main(p)));

p = await person(); await next(ann); await go(p, "/login"); await press(p, "Google"); ok("next time Google signs straight in", path(p) === "/app", p.url());
let q = await person(); await go(q, "/login"); await login(q, "ann@new.test", "none"); await q.locator(".note.bad").waitFor(); ok("there is no password that opens it", path(q) === "/login");
await go(p, "/app/account"); await p.fill("[name=next]", "a-new-pass-9"); await p.fill("[name=again]", "a-new-pass-9"); await p.locator("button", { hasText: "Save password" }).click(); await p.locator(".note.good").waitFor(); await go(p, "/app/account"); ok("after choosing one, Google can be disconnected", (await main(p)).includes("Disconnect") && (await main(p)).includes("Current password"));
await p.locator("button", { hasText: "Disconnect" }).click(); await p.waitForFunction(() => !document.querySelector("main").innerText.includes("Disconnect")); ok("disconnected", true);
q = await person(); await next(ann); await go(q, "/login"); await press(q, "Google"); ok("then Google asks for the password again", path(q) === "/login?social=connect", q.url());

// Someone who already has a login
const admin = { sub: "g-2", email: "admin@demo.local", email_verified: true, name: "Not Grace" }; p = await person(); await next(admin); await go(p, "/login"); await press(p, "Google");
ok("a known email must prove itself first", path(p) === "/login?social=connect" && (await main(p)).includes("already a login"), p.url()); await go(p, "/app"); ok("and is not signed in yet", /\/login/.test(p.url()));
await go(p, "/login?social=connect"); await login(p, "admin@demo.local", "wrong-pass"); await p.locator(".note.bad").waitFor(); await login(p, "admin@demo.local"); await p.waitForURL(/\/app$/);
p = await person(); await next(admin); await go(p, "/login"); await press(p, "Google"); ok("after the password once, Google opens it", path(p) === "/app", p.url());

// Facebook: its email is not trusted, and connecting from My account
p = await person(); await next({ sub: "f-9", email: "admin@demo.local", name: "Mallory" }); await go(p, "/login"); await press(p, "Facebook"); ok("Facebook with someone else's email gets no entry", path(p) === "/login?social=connect", p.url());
p = await person(); await go(p, "/login"); await login(p, "teacher@demo.local"); await p.waitForURL(/\/app$/); await next({ sub: "f-1", name: "Teacher T" }); await go(p, "/app/account"); await press(p, "Connect Facebook"); ok("a teacher connects Facebook in My account", path(p) === "/app/account?social=connected" && (await main(p)).includes("Disconnect"), p.url());
p = await person(); await next({ sub: "f-1", name: "Teacher T" }); await go(p, "/login"); await press(p, "Facebook"); ok("and signs in with it, even without an email", path(p) === "/app", p.url());
p = await person(); await go(p, "/login"); await login(p, "parent@demo.local"); await p.waitForURL(/\/app$/); await next({ sub: "f-1", name: "Teacher T" }); await go(p, "/app/account"); await press(p, "Connect Facebook"); ok("the same account can't open two logins", path(p) === "/app/account?social=taken", p.url());
p = await person(); await next({ sub: "f-2", name: "No Email" }); await go(p, "/signup"); await press(p, "Facebook"); await p.fill("[name=school_name]", "Face School"); await p.fill("[name=email]", "typed@x.test"); await p.fill("[name=phone]", "0966 100 300"); await p.selectOption("[name=currency]", "ZMW"); await p.click("form button.primary"); await p.waitForURL(/\/app$/); ok("a school can be made with Facebook", true);

// Things that must not work
for (const lie of ["aud", "nonce"]) { p = await person(); await next({ ...admin, lie }); await go(p, "/login"); await press(p, "Google"); ok(`an answer with the wrong ${lie} is refused`, path(p) === "/login?social=failed", p.url()); }
p = await person(); await next({ cancel: true }); await go(p, "/login"); await press(p, "Google"); ok("cancelling explains itself", path(p) === "/login?social=cancelled" && (await main(p)).includes("cancelled"), p.url());
p = await person(); await go(p, "/auth/google/callback?code=abc&state=def"); ok("a link from someone else is refused", path(p) === "/login?social=failed", p.url());
await p.context().addCookies([{ name: "social_person", value: "google." + Buffer.from(JSON.stringify({ provider: "google", subject: "g-2", email: "admin@demo.local", verified: true, name: "x", until: Date.now() + 1e6 })).toString("base64url") + ".forged", url: base }]); await go(p, "/signup?social=new"); ok("a forged note is ignored", await p.locator("[name=password]").count() === 1);
const r = await p.request.get(base + "/auth/twitter"); ok("other services don't exist", r.status() === 404);
p = await person(); await p.setViewportSize({ width: 390, height: 844 }); await go(p, "/login"); ok("fits a phone", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.argv[4]) { await p.screenshot({ path: `${process.argv[4]}/social-login.png` }); await next({ sub: "g-77", email: "new@gmail.test", email_verified: true, name: "Mary Banda" }); await go(p, "/signup"); await press(p, "Google"); await p.screenshot({ path: `${process.argv[4]}/social-signup.png`, fullPage: true }); }
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
