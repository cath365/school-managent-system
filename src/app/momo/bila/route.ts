import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { refreshMerchant, schoolOfMerchant } from "@/lib/merchants";
import { bilaSigned, ownerBila, paidAfterAll, refresh } from "@/lib/momo";

/** Bila's webhook: payment.completed and payment.failed, and merchant.ready and the other merchant events about a school's own balance. It is set once
    for the whole Bila account, to this address. The body only says which payment or school to look at: nothing in it is trusted, Bila itself is asked.
    When the account has the webhook signing secret, a notice Bila didn't sign is turned away. Bila wants an answer within 10 seconds, so the check
    runs after the answer; a notice sent again (same X-Bila-Delivery) finds the work already done. */
export async function POST(req: Request) {
  const raw = (await req.text()).slice(0, 100_000); const event = req.headers.get("x-bila-event") ?? ""; let body: any = null; let check: (() => Promise<unknown>) | null = null;
  try { body = JSON.parse(raw); } catch { /* not ours */ }
  const db = await getDb(); const ref = body?.reference;
  if (event.startsWith("merchant.")) {
    const school = typeof body?.id === "string" ? await schoolOfMerchant(db, body.id) : null; if (school) check = () => refreshMerchant(db, school, true);
  } else if (typeof ref === "string" && /^[0-9a-f-]{36}$/i.test(ref)) {
    const [m] = await db.select().from(s.momoPayments).where(and(eq(s.momoPayments.provider, "bila"), eq(s.momoPayments.outsideId, ref)));
    if (m) check = async () => (m.status === "waiting" ? refresh(db, m, true) : m.status === "failed" && event.endsWith(".completed") ? paidAfterAll(db, m) : null);
  }
  if (!check) return Response.json({ received: true }); // payouts and other events: nothing to do
  const secret = (await ownerBila(db))?.settings.webhookSecret;
  if (secret && !bilaSigned(secret, raw, { signature: req.headers.get("x-bila-signature"), timestamp: req.headers.get("x-bila-timestamp") })) return Response.json({ error: "The signature does not match." }, { status: 401 });
  const run = () => check().then(() => undefined, (e) => console.error("bila webhook", e)); try { after(run); } catch { await run(); }
  return Response.json({ received: true });
}
