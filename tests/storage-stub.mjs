/* A small stand-in for Supabase Storage, so file uploads can be tested without a real account.
   node tests/storage-stub.mjs 54399   then start the app with SUPABASE_URL=http://127.0.0.1:54399 SUPABASE_SECRET_KEY=test
   GET /__list shows what is stored: { "<bucket>/<path>": size }. */
import { createServer } from "node:http";
const port = Number(process.argv[2] ?? 54399); const buckets = new Set(); const objects = new Map();
const body = (req) => new Promise((ok) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => ok(Buffer.concat(parts))); });
const send = (res, code, json) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(json)); };
createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname); const data = await body(req);
  if (url === "/__list") return send(res, 200, Object.fromEntries([...objects].map(([k, v]) => [k, v.bytes.length])));
  if (req.headers.apikey !== "test" || req.headers.authorization !== "Bearer test") return send(res, 401, { error: "Unauthorized" });
  let m;
  if (req.method === "POST" && url === "/storage/v1/bucket") {
    const { id, public: open } = JSON.parse(data); if (open) return send(res, 400, { error: "the test expects a private bucket" });
    if (buckets.has(id)) return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    buckets.add(id); return send(res, 200, { name: id });
  }
  if (req.method === "GET" && (m = /^\/storage\/v1\/object\/authenticated\/([^/]+)\/(.+)$/.exec(url))) {
    const o = objects.get(`${m[1]}/${m[2]}`); if (!o) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "Content-Type": o.mime }); return res.end(o.bytes);
  }
  if (req.method === "POST" && (m = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(url))) {
    if (!buckets.has(m[1])) return send(res, 400, { statusCode: "404", error: "Bucket not found" });
    const key = `${m[1]}/${m[2]}`; if (objects.has(key) && req.headers["x-upsert"] !== "true") return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    objects.set(key, { bytes: data, mime: req.headers["content-type"] }); return send(res, 200, { Key: key });
  }
  if (req.method === "DELETE" && (m = /^\/storage\/v1\/object\/([^/]+)$/.exec(url))) {
    const gone = JSON.parse(data).prefixes.filter((p) => objects.delete(`${m[1]}/${p}`)); return send(res, 200, gone.map((name) => ({ name })));
  }
  send(res, 404, { error: "unknown route " + req.method + " " + url });
}).listen(port, "127.0.0.1", () => console.log(`Storage stand-in on http://127.0.0.1:${port}`));
