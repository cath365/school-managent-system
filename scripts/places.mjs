/* Makes data/places-zm.tsv, the places of Zambia the app can find by name without asking anyone: areas, towns, villages, schools, clinics, markets, shops, bus stops.
   They come from OpenStreetMap (free, ODbL: the maps name it). Once in a while, for new places: node scripts/places.mjs [an answer of Overpass saved before] */
import { readFileSync, writeFileSync } from "node:fs"; import path from "node:path";
const Q = `[out:json][timeout:90];area["ISO3166-1"="ZM"][admin_level=2]->.z;(
 nwr(area.z)[name][place~"^(city|town|suburb|quarter|neighbourhood|village|locality)$"];
 nwr(area.z)[name][amenity~"^(school|college|university|kindergarten|clinic|hospital|marketplace|police|bus_station|fuel|place_of_worship|townhall|courthouse|post_office|library|community_centre)$"];
 nwr(area.z)[name][shop~"^(mall|supermarket|department_store)$"];nwr(area.z)[name][highway=bus_stop];nwr(area.z)[name][tourism~"^(hotel|museum|attraction|guest_house)$"];nwr(area.z)[name][leisure~"^(stadium|park|sports_centre)$"];nwr(area.z)[name][aeroway=aerodrome];);out center tags qt;`;
const saved = process.argv[2]; const got = saved ? JSON.parse(readFileSync(saved, "utf8")) : await (await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "user-agent": "place-list/1.0" }, body: new URLSearchParams({ data: Q }) })).json();
/** One letter for each kind: KINDS in src/lib/places.ts. */
const KIND = { city: "t", town: "t", suburb: "a", quarter: "a", neighbourhood: "a", locality: "v", village: "v", school: "s", kindergarten: "s", college: "s", university: "s", library: "o", clinic: "h", hospital: "h", marketplace: "m", mall: "m", supermarket: "m", department_store: "m", bus_station: "b", bus_stop: "b", fuel: "f", police: "p", place_of_worship: "c", hotel: "g", guest_house: "g" };
const KNOWN = { "University Teaching Hospital": "UTH", "University of Zambia": "UNZA" }; // short names everybody says
const tidy = (y) => y.replace(/\s+/g, " ").trim(); const NAMES = { Mutendere: "Mtendere" }; // its own clinic, market, police and schools write it so
const all = got.elements.flatMap((e) => { const g = e.tags, lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon; const v = g.place ?? g.amenity ?? g.shop ?? (g.highway === "bus_stop" ? "bus_stop" : null) ?? g.tourism ?? g.leisure ?? g.aeroway; const name = tidy(NAMES[g.name] ?? g["name:en"] ?? g.name);
  const also = [...new Set([g.name, KNOWN[g.name], g.alt_name, g.short_name, g.official_name, g.loc_name, g.old_name].flatMap((y) => (y ? y.split(";").map(tidy) : [])))].filter((y) => y && y !== name && y.length < 90).slice(0, 4).join("; "); return lat && name.length > 1 && name.length < 90 ? [{ name, also, k: KIND[v] ?? "o", v, lat, lng }] : []; });
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 110_574, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
const areas = all.filter((x) => x.k === "a"), towns = all.filter((x) => x.k === "t"); const nearest = (x, list, most) => { let best = null, d = most; for (const y of list) { if (y === x) continue; const m = metres(x, y); if (m < d) { d = m; best = y; } } return best?.name ?? ""; };
const seen = new Map(); const rows = [];
for (const x of all.sort((a, b) => a.name.localeCompare(b.name) || a.lat - b.lat)) {
  const key = `${x.name.toLowerCase()}|${x.k}`; const same = seen.get(key) ?? []; if (same.some((y) => metres(x, y) < (x.k === "a" || x.k === "t" ? 3000 : 250))) continue; seen.set(key, [...same, x]); // the same place drawn twice: a point and a building, or a stop on each side of the road
  const area = "tv".includes(x.k) ? "" : x.k === "a" ? "" : nearest(x, areas, 2500), town = x.v === "city" ? "" : nearest(x, towns, x.k === "t" ? 0 : 30_000); rows.push([x.name, x.k, x.lat.toFixed(5), x.lng.toFixed(5), [area, town].filter((y, i, l) => y && y !== x.name && l.indexOf(y) === i).join(", "), x.also].join("\t").trimEnd());
}
if (rows.length < 5000) throw new Error(`only ${rows.length} places: the old list stays`); const out = path.resolve(import.meta.dirname, "..", "data", "places-zm.tsv"); writeFileSync(out, rows.join("\n") + "\n"); console.log(`${rows.length} places, ${Math.round(readFileSync(out).length / 1024)} KB`);
