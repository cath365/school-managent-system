/* A stand-in for a routing service, for tests only. It answers OSRM's table question with roads 1.4 times the straight line, driven at 8 m/s,
   and lists what it was asked at /__asked: node tests/routing-stub.mjs 54510, then start the app with ROUTING_URL=http://127.0.0.1:54510.
   With "ways" after the port it also stands in for Mapbox (MAPBOX_TOKEN=test MAPBOX_TEST_URL=http://127.0.0.1:54510): the way through the points with traffic on
   it, a second way to one place, and the best order (the points as they were sent, the middle ones turned round): tests/route.mjs */
import http from "node:http";
const port = Number(process.argv[2] ?? 54510), ways = process.argv[3] === "ways"; const asked = [];
const metres = ([lng1, lat1], [lng2, lat2]) => { const r = Math.PI / 180, dl = (lat2 - lat1) * r, dn = (lng2 - lng1) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dn / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
http.createServer((q, res) => {
  const u = new URL(q.url, "http://x"); res.setHeader("content-type", "application/json");
  if (u.pathname === "/__asked") return res.end(JSON.stringify(asked));
  const w = ways && u.pathname.match(/^\/(directions\/v5|optimized-trips\/v1)\/mapbox\/driving-traffic\/(.+)$/);
  if (w) {
    const pts = w[2].split(";").map((p) => p.split(",").map(Number)); asked.push(u.pathname + u.search);
    if (w[1] !== "directions/v5") { const n = pts.length, last = u.searchParams.get("destination") === "last" ? n - 1 : n; return res.end(JSON.stringify({ code: "Ok", waypoints: pts.map((_, i) => ({ waypoint_index: i === 0 || i >= last ? i : last - i })) })); }
    // Each part goes round a corner in 20 steps; the middle of it is slow, and the second way swings out further.
    const road = (a, b, out) => Array.from({ length: 21 }, (_, i) => { const k = i / 20, bow = Math.sin(k * Math.PI) * out; return [a[0] + (b[0] - a[0]) * k + (b[1] - a[1]) * bow, a[1] + (b[1] - a[1]) * k - (b[0] - a[0]) * bow]; });
    const route = (out, slow, names) => { const legs = [], line = [pts[0]]; for (let i = 1; i < pts.length; i++) { const part = road(pts[i - 1], pts[i], out); line.push(...part.slice(1)); const d = part.slice(1).reduce((n, p, k) => n + metres(part[k], p), 0);
      const half = d / 2, says = (text, first) => [...(first ? [[half, `Drive on ${names}.`]] : []), [Math.min(400, half - 50), `In 400 meters, ${text}`], [60, text]].map(([distanceAlongGeometry, announcement]) => ({ distanceAlongGeometry, announcement }));
      const steps = u.searchParams.get("steps") !== "true" ? [] : [{ distance: half, name: names, maneuver: { type: "depart", instruction: `Drive on ${names}.` }, voiceInstructions: says("Turn right onto Church Road.", true) }, { distance: half, name: "Church Road", maneuver: { type: "turn", modifier: "right", instruction: "Turn right onto Church Road." }, voiceInstructions: says("You have arrived.") }, { distance: 0, name: "", maneuver: { type: "arrive", instruction: "You have arrived." }, voiceInstructions: [] }];
      legs.push({ steps, duration: d / slow, distance: d, summary: names, annotation: { congestion: part.slice(1).map((_, k) => (slow < 7 && k > 6 && k < 13 ? (k > 9 ? "severe" : "heavy") : k === 3 ? "moderate" : "low")) } }); }
      const s = legs.reduce((n, l) => n + l.duration, 0); return { duration: s, duration_typical: s - (slow < 7 ? 240 : 0), geometry: { coordinates: line }, legs }; };
    return res.end(JSON.stringify({ code: "Ok", routes: [route(0.12, 6, "Great East Road"), ...(u.searchParams.get("alternatives") === "true" ? [route(-0.3, 8, "Kamloops Road")] : [])] }));
  }
  const m = u.pathname.match(/^\/table\/v1\/driving\/(.+)$/); if (!m) { res.statusCode = 404; return res.end(JSON.stringify({ code: "InvalidUrl" })); }
  const pts = m[1].split(";").map((p) => p.split(",").map(Number)); asked.push(u.pathname + u.search);
  const d = pts.map((p) => metres(pts[0], p) * 1.4); res.end(JSON.stringify({ code: "Ok", durations: [d.map((x) => x / 8)], distances: [d] }));
}).listen(port, "127.0.0.1", () => console.log(`routing stub on ${port}`));
