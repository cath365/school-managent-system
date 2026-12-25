import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { getSession } from "@/lib/core";
import { isStaffRole } from "@/lib/access";
import { isUuid } from "@/lib/format";
import { shownOnSite } from "@/lib/site-data";
import { getObject, inStorage, storagePath } from "@/lib/storage";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const gone = () => new Response("Not found", { status: 404 });
  if (!isUuid(id)) return gone();
  const db = await getDb();
  const [meta] = await db.select({ schoolId: s.files.schoolId, access: s.files.access, uploadedBy: s.files.uploadedBy }).from(s.files).where(eq(s.files.id, id));
  if (!meta) return gone();
  if (meta.access !== "public") {
    const me = (await getSession())?.user;
    const owner = !!me && me.role === "owner" && !me.schoolId;
    const allowed = me && (owner ? meta.access === "platform" : me.schoolId === meta.schoolId && (meta.access === "school" || isStaffRole(me.role) || me.role === "proprietor" || meta.uploadedBy === me.id));
    if (!allowed && !(meta.access === "school" && meta.schoolId && await shownOnSite(db, id, meta.schoolId))) return gone();
  }
  const [f] = await db.select().from(s.files).where(eq(s.files.id, id));
  if (!f) return gone();
  // Files saved since storage was set up are read from there; older ones still come from the database.
  let body: BodyInit = new Uint8Array(f.data);
  if (inStorage(f)) {
    const stream = await getObject(storagePath(f.schoolId, f.id)).catch((e) => { console.error(e); return null; });
    if (!stream) return gone();
    body = stream;
  }
  const show = /^(image|audio|video)\//.test(f.mime) || f.mime === "application/pdf";
  return new Response(body, { headers: {
    "Content-Type": f.mime || "application/octet-stream", "Content-Length": String(inStorage(f) ? f.size : f.data.length),
    "Content-Disposition": `${show ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }),
    "Cache-Control": meta.access === "public" ? "public, max-age=86400" : "private, max-age=3600", "X-Content-Type-Options": "nosniff",
  } });
}
