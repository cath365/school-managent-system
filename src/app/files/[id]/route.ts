import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { getSession } from "@/lib/core";
import { isStaffRole } from "@/lib/access";
import { isUuid } from "@/lib/format";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const gone = new Response("Not found", { status: 404 });
  if (!isUuid(id)) return gone;
  const db = await getDb();
  const [meta] = await db.select({ schoolId: s.files.schoolId, access: s.files.access, uploadedBy: s.files.uploadedBy }).from(s.files).where(eq(s.files.id, id));
  if (!meta) return gone;
  if (meta.access !== "public") {
    const me = (await getSession())?.user; if (!me) return gone;
    const owner = me.role === "owner" && !me.schoolId;
    if (owner ? meta.access !== "platform" : me.schoolId !== meta.schoolId) return gone;
    if (!owner && meta.access !== "school" && !isStaffRole(me.role) && meta.uploadedBy !== me.id) return gone;
  }
  const [f] = await db.select().from(s.files).where(and(eq(s.files.id, id)));
  const show = /^(image|audio|video)\//.test(f.mime) || f.mime === "application/pdf";
  return new Response(new Uint8Array(f.data), { headers: {
    "Content-Type": f.mime, "Content-Length": String(f.data.length), "Content-Disposition": `${show ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }),
    "Cache-Control": meta.access === "public" ? "public, max-age=86400" : "private, max-age=3600", "X-Content-Type-Options": "nosniff",
  } });
}
