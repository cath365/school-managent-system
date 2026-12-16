/* Answers in place of Zambox for the tests: node tests/sms-stub.mjs 54500. POST /__fail makes the next sends fail; GET /__sent lists what arrived. */
import { createServer } from "node:http"; const sent = []; let fail = 0;
createServer((q, r) => { let body = ""; q.on("data", (c) => (body += c)); q.on("end", () => { const json = (code, x) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(x)); };
  if (q.url === "/__sent") return json(200, sent); if (q.url === "/__fail") { fail = Number(body) || 1; return json(200, {}); } if (q.url === "/api/billing/v1/wallet") return json(200, { balance: 512.5, available: 512.5, currency: "ZMW" });
  if (q.url === "/api/messaging/v1/sms/send") { if (q.headers.authorization !== "Bearer testkey") return json(401, { error: "unauthorized" }); if (fail > 0) { fail--; return json(400, { message: "invalid number" }); } const m = JSON.parse(body); sent.push(m); return json(201, { id: `zmb_${sent.length}`, status: "queued", channel: "sms" }); }
  json(404, {}); }); }).listen(Number(process.argv[2] ?? 54500), "127.0.0.1");
