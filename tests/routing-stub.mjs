/* A stand-in for a routing service, for tests only. It answers OSRM's table question with roads 1.4 times the straight line, driven at 8 m/s,
   and lists what it was asked at /__asked: node tests/routing-stub.mjs 54510, then start the app with ROUTING_URL=http://127.0.0.1:54510 */
import http from "node:http";
const port = Number(process.argv[2] ?? 54510); const asked = [];
const metres = ([lng1, lat1], [lng2, lat2]) => { const r = Math.PI / 180, dl = (lat2 - lat1) * r, dn = (lng2 - lng1) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dn / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
http.createServer((q, res) => {
  const u = new URL(q.url, "http://x"); res.setHeader("content-type", "application/json");
  if (u.pathname === "/__asked") return res.end(JSON.stringify(asked));
  const m = u.pathname.match(/^\/table\/v1\/driving\/(.+)$/); if (!m) { res.statusCode = 404; return res.end(JSON.stringify({ code: "InvalidUrl" })); }
  const pts = m[1].split(";").map((p) => p.split(",").map(Number)); asked.push(u.pathname + u.search);
  const d = pts.map((p) => metres(pts[0], p) * 1.4); res.end(JSON.stringify({ code: "Ok", durations: [d.map((x) => x / 8)], distances: [d] }));
}).listen(port, "127.0.0.1", () => console.log(`routing stub on ${port}`));
