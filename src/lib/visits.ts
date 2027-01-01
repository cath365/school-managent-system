import "server-only";
import { createHash } from "node:crypto";
import { and, eq, gt, gte, isNotNull, lt, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { pushKeys } from "@/lib/alerts";
import { ownHost } from "@/lib/domain";
import { addDays, today } from "@/lib/format";

/* Visitors of the public pages, counted the privacy-friendly way: no address is kept, and the code for a visitor
   is made from a secret, the day, the address and the browser, so it changes every day and can't be turned back. */
export const TZ = "Africa/Lusaka";
export const PUBLIC = /^\/($|fr$|sw$|zambia$|signup$|login$|privacy$|terms$|s\/[a-z0-9-]{1,60}(\/[a-z0-9-]{1,80}){0,2}$)/;
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|python|curl|wget|fetch|axios|monitor|scan/i;
const SOURCES: [RegExp, string][] = [[/(^|\.)google\./, "Google"], [/(^|\.)bing\.com$/, "Bing"], [/facebook\.com$|(^|\.)fb\.(com|me)$|messenger\.com$/, "Facebook"], [/instagram\.com$/, "Instagram"], [/whatsapp\.(com|net)$|^wa\.me$/, "WhatsApp"], [/^t\.co$|twitter\.com$|^x\.com$/, "X (Twitter)"], [/linkedin\.com$|^lnkd\.in$/, "LinkedIn"], [/tiktok\.com$/, "TikTok"], [/youtube\.com$|^youtu\.be$/, "YouTube"], [/yahoo\./, "Yahoo"]];
export const INSIDE = "(inside)";

let secret: string | null = null;
export const device = (ua: string) => (/iPad|Tablet|Tab\b/i.test(ua) ? "tablet" : /Mobi|Android|iPhone|iPod/i.test(ua) ? "phone" : "computer");
export function sourceOf(ref: string, host: string) {
  if (!ref) return "Direct"; let h: string; try { h = new URL(ref).hostname.toLowerCase().replace(/^www\./, ""); } catch { return "Direct"; }
  if (!h || h === host.replace(/^www\./, "")) return INSIDE;
  return SOURCES.find(([re]) => re.test(h))?.[1] ?? h.slice(0, 80);
}

/** Records one page seen. Returns false when it isn't counted (a robot, a page that isn't public, or the same page again). */
export async function recordVisit(db: DB, v: { path: string; ref: string; first: boolean; ip: string; ua: string; country: string | null; host: string }) {
  let path = v.path.toLowerCase().replace(/\/+$/, "") || "/";
  // On a school's own address its pages are at the top; they are counted together with the same pages under /s/<school>
  const own = ownHost(v.host, process.env.APP_URL);
  if (own) { const [x] = await db.select({ slug: s.schools.slug }).from(s.schools).where(eq(s.schools.domain, own)); if (!x) return false; path = `/s/${x.slug}${path === "/" ? "" : path}`; }
  if (!PUBLIC.test(path) || !v.ua || BOT.test(v.ua)) return false;
  secret ??= (await pushKeys(db)).privateKey; const day = today(TZ);
  const visitor = createHash("sha256").update(`${secret}|${day}|${v.ip}|${v.ua}`).digest("base64url").slice(0, 22);
  const [again] = await db.select({ id: s.visits.id }).from(s.visits).where(and(eq(s.visits.visitor, visitor), eq(s.visits.path, path), gt(s.visits.createdAt, new Date(Date.now() - 30 * 60_000)))).limit(1);
  if (again) return false;
  const slug = /^\/s\/([a-z0-9-]+)/.exec(path)?.[1]; const [school] = slug ? await db.select({ id: s.schools.id }).from(s.schools).where(eq(s.schools.slug, slug)) : [];
  if (slug && !school) return false;
  const source = v.first ? sourceOf(v.ref, v.host) : INSIDE;
  const country = v.country && /^[A-Z]{2}$/.test(v.country) && v.country !== "XX" ? v.country : null;
  await db.insert(s.visits).values({ day, path, schoolId: school?.id ?? null, visitor, country, device: device(v.ua), source });
  if (Math.random() < 0.005) await db.delete(s.visits).where(lt(s.visits.day, addDays(day, -400))); // kept for about a year
  return true;
}

/* ------------------------------------------------------------------ for the owner */

export const PERIODS = { today: 1, week: 7, month: 30, year: 365 } as const;
export type Period = keyof typeof PERIODS;
const people = sql<number>`count(distinct (${s.visits.day}, ${s.visits.visitor}))::int`;
const views = sql<number>`count(*)::int`;

/** The figures for the owner, or with schoolId for one school's own website. */
export async function visitStats(db: DB, period: Period, schoolId?: string) {
  const end = today(TZ); const from = addDays(end, -(PERIODS[period] - 1)); const v = s.visits; const mine = schoolId ? eq(v.schoolId, schoolId) : undefined; const since = and(gte(v.day, from), mine);
  const byMonth = period === "year"; const byHour = period === "today";
  const bucket = byHour ? sql<string>`to_char(${v.createdAt} at time zone ${TZ}, 'HH24')` : byMonth ? sql<string>`to_char(${v.day}, 'YYYY-MM')` : sql<string>`to_char(${v.day}, 'YYYY-MM-DD')`;
  const [[total], [now], [joined], series, pages, sources, countries, devices, schools] = await Promise.all([
    db.select({ people, views }).from(v).where(since),
    db.select({ n: sql<number>`count(distinct ${v.visitor})::int` }).from(v).where(and(gt(v.createdAt, new Date(Date.now() - 5 * 60_000)), mine)),
    schoolId ? [{ n: 0 }] : db.select({ n: sql<number>`count(*)::int` }).from(s.schools).where(sql`(${s.schools.createdAt} at time zone ${TZ})::date >= ${from}`),
    db.select({ at: bucket, people }).from(v).where(since).groupBy(sql`1`),
    db.select({ path: v.path, school: s.schools.name, people, views }).from(v).leftJoin(s.schools, eq(s.schools.id, v.schoolId)).where(since).groupBy(v.path, s.schools.name).orderBy(sql`3 desc`).limit(12),
    db.select({ name: v.source, people }).from(v).where(and(since, sql`${v.source} <> ${INSIDE}`)).groupBy(v.source).orderBy(sql`2 desc`).limit(10),
    db.select({ name: v.country, people }).from(v).where(since).groupBy(v.country).orderBy(sql`2 desc`).limit(10),
    db.select({ name: v.device, people }).from(v).where(since).groupBy(v.device).orderBy(sql`2 desc`),
    schoolId ? [] : db.select({ id: v.schoolId, name: s.schools.name, people, views }).from(v).innerJoin(s.schools, eq(s.schools.id, v.schoolId)).where(and(since, isNotNull(v.schoolId))).groupBy(v.schoolId, s.schools.name).orderBy(sql`3 desc`).limit(15),
  ]);
  // Every day or month of the period, with nothing where nobody came
  const keys = byHour ? Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")) : byMonth ? Array.from({ length: 12 }, (_, i) => { const d = new Date(`${end.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 11 + i); return d.toISOString().slice(0, 7); }) : Array.from({ length: PERIODS[period] }, (_, i) => addDays(from, i));
  const by = new Map(series.map((r) => [r.at, r.people]));
  return { from, end, byMonth, byHour, total, now: now.n, joined: joined.n, series: keys.map((k) => ({ at: k, people: by.get(k) ?? 0 })), pages, sources, countries, devices, schools };
}
