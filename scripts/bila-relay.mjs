/* The payment relay: passes SchoolDesk's calls on to Bila from a server with a fixed address.
   Bila takes calls only from addresses on the account's IP allowlist, and Vercel has no fixed address, so SchoolDesk calls this relay instead
   (BILA_RELAY_URL), and the relay calls Bila from its own fixed address, which is the one on the allowlist.

   It has no packages to install: node scripts/bila-relay.mjs, with Node 20 or later. Put it behind HTTPS (docs/bila-relay.md shows how).
     RELAY_KEY   required. A long random secret, the same as BILA_RELAY_KEY on Vercel. Calls without it are turned away.
     PORT        default 8787. HOST: default 127.0.0.1, so only the HTTPS server in front of it can reach it.

   It passes on only Bila's own paths, /live/api/v1/bila/... to api.usebila.com and /sandbox/api/v1/bila/... to sandbox.usebila.com, with
   only the API key, the school a payment is for (Bila-Merchant) and the body. Without that name Bila would put a school's fees in the platform's own
   wallet, so a call whose name is unreadable is turned away, never sent on without it. It keeps nothing: no keys, no bodies, no log of what was paid.
   GET /health answers "ok" for checks. */
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

const MAX_BODY = 64 * 1024;
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

/** Starts the relay. upstream lets the automatic tests answer in place of Bila.
    @param {{ key?: string, port?: number, host?: string, upstream?: { live: string, sandbox: string }, log?: (line: string) => void }} [o]
    @returns {Promise<import("node:http").Server>} */
export function startRelay({ key, port = 8787, host = "127.0.0.1", upstream = { live: "https://api.usebila.com", sandbox: "https://sandbox.usebila.com" }, log = console.log } = {}) {
  if (!key || key.length < 24) throw new Error("RELAY_KEY must be set to a random secret of at least 24 characters.");
  const server = http.createServer((req, res) => {
    const started = Date.now(); const send = (code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
    const done = (code) => log(`${new Date().toISOString()} ${req.method} ${(req.url ?? "").split("?")[0].slice(0, 120)} ${code} ${Date.now() - started}ms`);
    if (req.method === "GET" && req.url === "/health") { res.writeHead(200, { "Content-Type": "text/plain" }); return res.end("ok"); }
    const m = /^\/(live|sandbox)(\/api\/v1\/bila\/[A-Za-z0-9._~\-/]*(\?[A-Za-z0-9=&._~-]*)?)$/.exec(req.url ?? "");
    if (!m || m[2].includes("..") || m[2].includes("//") || !["GET", "POST"].includes(req.method ?? "")) { done(404); return send(404, { status: false, relay: true, message: "Not a Bila address." }); }
    if (!same(req.headers["x-relay-key"] ?? "", key)) { done(401); return send(401, { status: false, relay: true, message: "The relay key is missing or wrong." }); }
    const merchant = req.headers["bila-merchant"]; if (merchant !== undefined && !/^[A-Za-z0-9]{10,60}$/.test(String(merchant))) { done(400); return send(400, { status: false, relay: true, message: "The school's name for this payment is not readable." }); }
    let size = 0; const parts = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(); } else parts.push(c); });
    req.on("end", async () => {
      const headers = { Accept: "application/json" }; if (req.headers["x-api-key"]) headers["x-api-key"] = String(req.headers["x-api-key"]); if (merchant) headers["Bila-Merchant"] = String(merchant); if (req.method === "POST") headers["Content-Type"] = "application/json";
      try {
        const r = await fetch(`${upstream[m[1]]}${m[2]}`, { method: req.method, headers, body: req.method === "POST" ? Buffer.concat(parts) : undefined, signal: AbortSignal.timeout(20_000), redirect: "error" });
        const text = await r.text(); res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" }); res.end(text); done(r.status);
      } catch (e) { done(502); send(502, { status: false, relay: true, message: e?.name === "TimeoutError" ? "Bila did not answer in time." : "Bila could not be reached." }); }
    });
  });
  return new Promise((ok) => server.listen(port, host, () => ok(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await startRelay({ key: process.env.RELAY_KEY, port: Number(process.env.PORT) || 8787, host: process.env.HOST || "127.0.0.1" }).catch((e) => { console.error(e.message); process.exit(1); });
  const a = s.address(); console.log(`Bila relay listening on ${a.address}:${a.port}`);
}
