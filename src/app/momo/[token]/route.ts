import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { mpesaReceipt, refresh } from "@/lib/momo";

/** Mobile money services call this when a payment finishes. What they send isn't trusted: the payment is checked with the service itself. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token; const ok = Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
  if (!/^[\w-]{20,60}$/.test(token)) return ok;
  const db = await getDb(); const [m] = await db.select().from(s.momoPayments).where(eq(s.momoPayments.token, token));
  if (!m || m.status !== "waiting") return ok;
  let body: unknown = null; try { body = JSON.parse((await req.text()).slice(0, 20_000)); } catch { /* not needed */ }
  const receipt = m.provider === "mpesa" ? mpesaReceipt(body, m.outsideId) : null;
  if (receipt && !m.receipt) await db.update(s.momoPayments).set({ receipt }).where(eq(s.momoPayments.id, m.id));
  await refresh(db, { ...m, receipt: receipt ?? m.receipt }, true).catch((e) => console.error(e));
  return ok;
}
