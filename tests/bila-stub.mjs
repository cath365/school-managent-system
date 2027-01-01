/* Answers in place of Bila for the browser tests: node tests/bila-stub.mjs 54700, and start the app with MOMO_TEST_URL=http://127.0.0.1:54700.
   0961111111 / 0971111111 / 095xxxxxxx pay after two checks; 0962222222 fails (not enough funds); 0977777777 waits until POST /__finish/<reference>.
   Schools with their own balance (Bila Platforms): POST /__school/<status>?needs=papers,terms sets how far every school is, as if Bila had decided it.
   GET /__seen lists the payment requests (who: the school each was for), GET /__schools the schools. */
import { createServer } from "node:http";
const pays = new Map(), seen = [], port = Number(process.argv[2] ?? 54700); const KEYS = { sk_test_good1234567890: "test", sk_live_good1234567890: "live" };
const schools = { test: new Map(), live: new Map() }; const open = { test: false, live: true }; // the test side is opened by asking for it, the live side by Bila
const ALL = ["terms", "id_check", "questions", "papers", "payout_account"]; const view = (m) => ({ id: m.id, reference: m.reference, name: m.tradingName, status: m.status, needs: m.needs, commissionPercent: m.commissionPercent });
createServer((q, r) => { let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => {
  const json = (code, x) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(x)); }; const ok = (data, code = 200) => json(code, { status: true, message: "ok", data }), no = (code, message) => json(code, { status: false, statusCode: code, message });
  const u = new URL(q.url, `http://127.0.0.1:${port}`), path = u.pathname;
  if (path === "/__seen") return json(200, seen); if (path === "/__schools") return json(200, [...schools.test.values(), ...schools.live.values()]);
  const fin = path.match(/^\/__finish\/(.+)$/); if (fin) { const p = pays.get(fin[1]); if (p) p.done = true; return json(200, {}); }
  const set = path.match(/^\/__school\/(\w+)$/); if (set) { for (const m of [...schools.test.values(), ...schools.live.values()]) Object.assign(m, { status: set[1], needs: (u.searchParams.get("needs") ?? "").split(",").filter(Boolean) }); return json(200, {}); }
  const side = KEYS[q.headers["x-api-key"]]; if (!side) return no(401, "Invalid API token"); const mine = schools[side]; const b = body ? JSON.parse(body) : {};
  if (path === "/bila/accounts") return ok({ data: [{ id: "cmrurfctf0002qci31ixsb3xg", type: "main", status: "active", currency: "ZMW" }] });
  if (path === "/bila/merchants/test-setup") { open[side] = true; return ok({}, 201); }
  if (path.startsWith("/bila/merchants") && !open[side]) return no(403, "Your account is not set up to work with other merchants.");
  if (path === "/bila/merchants" && q.method === "GET") return ok({ merchants: [...mine.values()].map(view) });
  if (path === "/bila/merchants") { const m = [...mine.values()].find((x) => x.reference === b.reference) ?? { id: `cmya7cx9d000e729${side}${mine.size + 1}`, status: "invited", needs: ALL, ...b }; mine.set(m.id, m); return ok({ ...view(m), joinLink: "https://www.usebila.com/join#first" }, 201); }
  const one = path.match(/^\/bila\/merchants\/(\w+)(?:\/(visit|money))?$/); if (one) { const m = mine.get(one[1]); if (!m) return no(404, "Merchant not found"); if (!one[2]) return ok(view(m));
    if (one[2] === "money" && m.status !== "ready") return no(409, "This merchant is not ready yet. Send them to finish setting up."); return ok({ joinLink: `https://www.usebila.com/${one[2] === "money" ? "money" : "join"}#now.${m.id}` }); }
  if (path === "/bila/collections/mobile-money" && q.method === "POST") { const who = q.headers["bila-merchant"]; const m = who ? mine.get(who) : null; seen.push({ ...b, who: who ?? null, side }); if (who && m?.status !== "ready") return no(403, "This merchant is not ready yet.");
    if (!pays.has(b.reference)) pays.set(b.reference, { ...b, polls: 0, fee: b.bearer === "customer" ? Math.round(b.amount) / 100 : 0, m }); return ok({ reference: b.reference, status: "pending", amount: b.amount, currency: "ZMW" }, 201); }
  const st = path.match(/^\/bila\/collections\/status\/(.+)$/); if (st) { const p = pays.get(decodeURIComponent(st[1])); if (!p) return no(404, "Collection not found"); p.polls++;
    const status = p.phone === "0962222222" ? (p.polls > 1 ? "failed" : "pay-offline") : p.phone === "0977777777" ? (p.done ? "successful" : "pay-offline") : p.polls > 1 ? "successful" : "pay-offline";
    const commission = p.m ? Math.round(p.amount * p.m.commissionPercent) / 100 : 0;
    return ok({ id: `cmrv2k8qa${p.reference.slice(0, 8)}`, amount: Number(p.amount), fee: p.fee, feeBearer: p.bearer, currency: "ZMW", reference: p.reference, status, message: status === "failed" ? "Not enough funds" : null,
      ...(p.m && { splits: [{ merchant: p.m.id, amount: p.amount, fee: p.fee, feeFromMerchant: 0, commission, net: p.amount - commission, status: "ready" }] }) }); }
  no(404, "not found"); }); }).listen(port, "127.0.0.1");
