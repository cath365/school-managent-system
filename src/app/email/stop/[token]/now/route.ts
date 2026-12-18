import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { isUuid } from "@/lib/format";

/** Turns the emails off or on. Mail programs with their own "unsubscribe" button call this too. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token; if (!isUuid(token)) return new Response(null, { status: 404 });
  const f = new URLSearchParams((await req.text()).slice(0, 500)); const oneClick = f.get("List-Unsubscribe") === "One-Click"; const off = oneClick || f.get("want") !== "on";
  const db = await getDb(); const [p] = await db.update(s.parents).set({ emailOff: off }).where(eq(s.parents.emailToken, token)).returning({ id: s.parents.id });
  if (!p) return new Response(null, { status: 404 }); return oneClick ? new Response("OK") : new Response(null, { status: 303, headers: { Location: `/email/stop/${token}` } });
}
