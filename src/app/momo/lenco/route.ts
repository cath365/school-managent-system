import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { refresh } from "@/lib/momo";

/** Optional Lenco webhook (collection.successful / collection.failed). The event only says which payment to look at:
    nothing in it is trusted, the payment is checked with Lenco itself. */
export async function POST(req: Request) {
  let ref: unknown = null;
  try { const e = JSON.parse((await req.text()).slice(0, 100_000)); ref = e?.data?.reference; } catch { /* not ours */ }
  if (typeof ref === "string" && /^[0-9a-f-]{36}$/i.test(ref)) {
    const db = await getDb(); const [m] = await db.select().from(s.momoPayments).where(and(eq(s.momoPayments.provider, "lenco"), eq(s.momoPayments.outsideId, ref)));
    if (m?.status === "waiting") await refresh(db, m, true).catch((e) => console.error(e));
  }
  return Response.json({ received: true });
}
