import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { isUuid } from "@/lib/format";
import { refresh } from "@/lib/momo";

/** Optional Flutterwave webhook. The event only says which payment to look at:
    nothing in it is trusted, the payment is checked with Flutterwave itself. */
export async function POST(req: Request) {
  let id: unknown = null;
  try { const e = JSON.parse((await req.text()).slice(0, 100_000)); id = e?.data?.tx_ref ?? e?.txRef ?? e?.data?.txRef; } catch { /* not ours */ }
  if (isUuid(id)) {
    const db = await getDb(); const [m] = await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, id));
    if (m?.provider === "flutterwave" && m.status === "waiting") await refresh(db, m, true).catch((e) => console.error(e));
  }
  return Response.json({ received: true });
}
