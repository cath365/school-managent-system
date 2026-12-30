/* Answers in place of Bila for the tests: node tests/bila-stub.mjs 54700.
   0961111111 / 0971111111 / 095xxxxxxx pay after two checks; 0962222222 fails (not enough funds); 0977777777 waits until POST /__finish/<reference>. GET /__seen lists the requests. */
import { createServer } from "node:http"; const pays = new Map(); const seen = []; const port = Number(process.argv[2] ?? 54700);
createServer((q, r) => { let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => {
  const json = (code, x) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(x)); }; const u = new URL(q.url, `http://127.0.0.1:${port}`);
  if (u.pathname === "/__seen") return json(200, seen); const fin = u.pathname.match(/^\/__finish\/(.+)$/); if (fin) { const p = pays.get(fin[1]); if (p) p.done = true; return json(200, {}); }
  if (q.headers["x-api-key"] !== "sk_test_good1234567890") return json(401, { status: false, message: "Invalid API token", errorCode: "09" });
  if (u.pathname === "/bila/accounts") return json(200, { status: true, data: { data: [{ id: "cmrurfctf0002qci31ixsb3xg", type: "main", status: "active", currency: "ZMW" }] } });
  if (u.pathname === "/bila/collections/mobile-money" && q.method === "POST") { const b = JSON.parse(body); seen.push(b); if (pays.has(b.reference)) return json(400, { status: false, message: "Duplicate reference", errorCode: "04" });
    pays.set(b.reference, { ...b, polls: 0, fee: b.bearer === "customer" ? Math.round(b.amount * 2.5) / 100 : 0 }); return json(200, { status: true, message: "", data: { reference: b.reference, status: "pending", amount: b.amount, currency: "ZMW" } }); }
  const st = u.pathname.match(/^\/bila\/collections\/status\/(.+)$/); if (st) { const p = pays.get(decodeURIComponent(st[1])); if (!p) return json(404, { status: false, message: "Collection not found", errorCode: "11" }); p.polls++;
    const status = p.phone === "0962222222" ? (p.polls > 1 ? "failed" : "pay-offline") : p.phone === "0977777777" ? (p.done ? "successful" : "pay-offline") : p.polls > 1 ? "successful" : "pay-offline";
    return json(200, { status: true, message: "", data: { id: "x", amount: Number(p.amount).toFixed(2), fee: p.fee.toFixed(2), feeBearer: p.bearer, currency: "ZMW", reference: p.reference, status, message: status === "failed" ? "Not enough funds" : null } }); }
  json(404, { status: false, message: "not found" }); }); }).listen(port, "127.0.0.1");
