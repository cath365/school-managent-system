/* A small stand-in for Google and Facebook, so signing in can be tested without real accounts.
   node tests/social-stub.mjs 54400   then start the app with SOCIAL_TEST_URL=http://127.0.0.1:54400 and any keys.
   POST /__next chooses who signs in next: { sub, email, email_verified, name, lie: "aud" | "nonce" } */
import { createHash } from "node:crypto"; import { createServer } from "node:http";
const codes = new Map(); let next = {}; const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"); let raw = ""; for await (const c of req) raw += c; const send = (n, x) => { res.writeHead(n, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); }; const f = new URLSearchParams(raw);
  if (u.pathname === "/__next") { next = JSON.parse(raw); return send(200, {}); }
  if (u.pathname === "/o/oauth2/v2/auth" || u.pathname.endsWith("/dialog/oauth")) {
    const code = Math.random().toString(36).slice(2); codes.set(code, { q: u.searchParams, who: next });
    const back = new URL(u.searchParams.get("redirect_uri")); if (next.cancel) back.searchParams.set("error", "access_denied"); else back.searchParams.set("code", code); back.searchParams.set("state", u.searchParams.get("state")); res.writeHead(302, { Location: back.href }); return res.end();
  }
  if (u.pathname === "/token" || u.pathname.endsWith("/oauth/access_token")) {
    const c = codes.get(f.get("code")); codes.delete(f.get("code")); if (!c || f.get("client_secret") !== "secret" || f.get("redirect_uri") !== c.q.get("redirect_uri")) return send(400, { error: "invalid_grant" });
    if (u.pathname !== "/token") { codes.set("tok", c); return send(200, { access_token: "tok" }); }
    if (createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") !== c.q.get("code_challenge")) return send(400, { error: "bad verifier" });
    const { lie, ...who } = c.who; return send(200, { id_token: `${b64({})}.${b64({ iss: "https://accounts.google.com", aud: lie === "aud" ? "someone-else" : c.q.get("client_id"), nonce: lie === "nonce" ? "x" : c.q.get("nonce"), exp: Date.now() / 1000 + 600, ...who })}.x` });
  }
  if (u.pathname.endsWith("/me")) { const w = codes.get("tok")?.who; return req.headers.authorization === "Bearer tok" && u.searchParams.get("appsecret_proof") ? send(200, { id: w.sub, name: w.name, email: w.email }) : send(401, {}); }
  send(404, {});
}).listen(Number(process.argv[2] ?? 54400), "127.0.0.1", () => console.log("ready"));
