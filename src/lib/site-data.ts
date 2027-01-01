import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, count, desc, eq, inArray, lte } from "drizzle-orm";
import { getDb, s, type DB } from "@/db";
import { getLang, getPlatform } from "./core";
import { ownHost } from "./domain";
import { today } from "./format";
import { translator } from "./i18n";
import { publicAccess } from "./public";
import { keepPhotos, siteOf, sitePhotos, type Site } from "./site";

const PICTURE = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Website pictures that still exist, belong to this school and may be seen by anyone. */
export async function ownPhotos(db: DB, sid: string, site: Site) {
  const ids = sitePhotos(site); const rows = ids.length ? await db.select({ id: s.files.id }).from(s.files).where(and(inArray(s.files.id, ids), eq(s.files.schoolId, sid), eq(s.files.access, "public"), inArray(s.files.mime, PICTURE))) : [];
  return keepPhotos(site, new Set(rows.map((r) => r.id)));
}
/** Where the website's pages are for this visitor: under /s/<school>, or at the top of the school's own address. main is the platform's front page. */
export type SiteAt = { home: string; news: string; main: string };
/** The school's own address once its website was seen answering there. */
export const liveDomain = (x: { domain: string | null; domainOkAt: Date | null }) => (x.domain && x.domainOkAt ? `https://${x.domain}` : null);
/** A school's website as a visitor may see it. Null when there is no such school or its time has ended.
    key is the school's name in the address, or its own address (it has a dot) when src/proxy.ts sent the visitor here. */
export const schoolSite = cache(async (key: string) => {
  const own = key.includes("."); const db = await getDb(); const [x] = await db.select().from(s.schools).where(eq(own ? s.schools.domain : s.schools.slug, key));
  if (own && ownHost((await headers()).get("host"), process.env.APP_URL) !== key) { if (x) redirect(`/s/${x.slug}`); return null; } // typed on the platform's address
  if (own && !x) redirect(process.env.APP_URL!); // an address that leads here but belongs to no school
  if (!x) return null;
  const platform = await getPlatform(); const access = await publicAccess(db, x, platform.graceDays); if (!access.open) return null;
  const lang = await getLang(x.lang); const at: SiteAt = own ? { home: "/", news: "/news", main: process.env.APP_URL! } : { home: `/s/${x.slug}`, news: `/s/${x.slug}/news`, main: "/" };
  const address = own ? `https://${x.domain}` : liveDomain(x); // search engines are told this one is the real address, as the same pages also open under /s/
  return { db, x, at, address, front: access.frontOffice, platform, lang, t: translator(lang), day: today(x.timezone), site: await ownPhotos(db, x.id, siteOf(x.site)) };
});
const published = (sid: string, day: string) => and(eq(s.notices.schoolId, sid), eq(s.notices.audience, "public"), lte(s.notices.publishOn, day));
const fields = { id: s.notices.id, title: s.notices.title, body: s.notices.body, publishOn: s.notices.publishOn, fileId: s.notices.fileId, mime: s.files.mime, fileName: s.files.name };
const tidy = (r: { mime: string | null; fileId: string | null }) => ({ picture: r.fileId && r.mime && PICTURE.includes(r.mime) ? r.fileId : null });
export async function siteNews(db: DB, sid: string, day: string, limit: number, offset = 0) {
  const rows = await db.select(fields).from(s.notices).leftJoin(s.files, eq(s.files.id, s.notices.fileId)).where(published(sid, day)).orderBy(desc(s.notices.publishOn), desc(s.notices.createdAt)).limit(limit).offset(offset); return rows.map((r) => ({ ...r, ...tidy(r) }));
}
export async function siteArticle(db: DB, sid: string, day: string, id: string) { const [r] = await db.select(fields).from(s.notices).leftJoin(s.files, eq(s.files.id, s.notices.fileId)).where(and(published(sid, day), eq(s.notices.id, id))); return r ? { ...r, ...tidy(r) } : null; }
export async function newsCount(db: DB, sid: string, day: string) { const [{ n }] = await db.select({ n: count() }).from(s.notices).where(published(sid, day)); return n; }
/** Photos of the gallery the school chose to show. */
export const sitePictures = (db: DB, sid: string, limit = 12) => db.select({ id: s.media.id, title: s.media.title, fileId: s.files.id }).from(s.media).innerJoin(s.files, eq(s.files.id, s.media.fileId)).where(and(eq(s.media.schoolId, sid), eq(s.media.onSite, true), inArray(s.files.mime, PICTURE))).orderBy(desc(s.media.createdAt)).limit(limit);

/** A file kept for the school is open to visitors only while the school shows it: with public news that is out, or as a chosen gallery photo. */
export async function shownOnSite(db: DB, id: string, sid: string) {
  const [x] = await db.select().from(s.schools).where(eq(s.schools.id, sid)); if (!x || !(await publicAccess(db, x, (await getPlatform()).graceDays)).open) return false;
  const [n] = await db.select({ id: s.notices.id }).from(s.notices).where(and(published(sid, today(x.timezone)), eq(s.notices.fileId, id))).limit(1); if (n) return true;
  const [m] = await db.select({ id: s.media.id }).from(s.media).where(and(eq(s.media.schoolId, sid), eq(s.media.fileId, id), eq(s.media.onSite, true))).limit(1); return !!m;
}
