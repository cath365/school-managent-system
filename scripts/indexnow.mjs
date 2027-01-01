/* Tells the search engines that take part in IndexNow (Bing, Yandex, Naver, Seznam and others; DuckDuckGo and Yahoo show Bing's results) which pages the
   live site has, so that they come and read them soon. Google doesn't take part: docs/search-engines.md. Only public addresses are sent, those in
   /sitemap.xml. The key proves that the site is ours: it is the public/<key>.txt the site itself shows.
   node scripts/indexnow.mjs https://your-site            add "show" to only see what would be sent */
import { readdirSync } from "node:fs";
const [site, show] = process.argv.slice(2); const base = site?.replace(/\/+$/, ""); if (!/^https:\/\//.test(base ?? "")) { console.error("Give the live https address."); process.exit(1); }
const key = readdirSync(new URL("../public/", import.meta.url)).map((f) => f.match(/^([0-9a-f]{32})\.txt$/)?.[1]).find(Boolean); if (!key) { console.error("No key file in public/."); process.exit(1); }
const get = async (path) => { const r = await fetch(base + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); return (await r.text()).trim(); };
if (await get(`/${key}.txt`) !== key) { console.error("The live site doesn't show the key yet: deploy first."); process.exit(1); }
const host = new URL(base).host, urls = [...(await get("/sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&")).filter((u) => new URL(u).host === host); console.log(urls.join("\n"));
if (show || !urls.length) process.exit(urls.length ? 0 : 1);
const r = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ host, key, keyLocation: `${base}/${key}.txt`, urlList: urls.slice(0, 10_000) }) });
console.log(r.status, r.status === 200 || r.status === 202 ? `${urls.length} addresses taken` : await r.text()); process.exitCode = r.status === 200 || r.status === 202 ? 0 : 1;
