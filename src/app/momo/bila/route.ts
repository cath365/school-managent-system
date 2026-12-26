import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { bilaSigned, hasKeys, momoAccount, ownerAccounts, refresh, toOwner } from "@/lib/momo";

/** Bila's webhook (payment.completed, payment.failed and the other events of the account). It is set once for the whole Bila account, in
    Bila's dashboard, to this address. The body only says which payment to look at: nothing in it is trusted, the payment is checked with
    Bila itself. When the account has the webhook signing secret, a notice Bila didn't sign is turned away. Bila wants an answer within
    10 seconds, so the check runs after the answer; a notice sent again (same X-Bila-Delivery) finds the payment already settled. */
export async function POST(req: Request) {
  const raw = (await req.text()).slice(0, 100_000); let ref: unknown = null;
  try { ref = JSON.parse(raw)?.reference; } catch { /* not ours */ }
  if (typeof ref !== "string" || !/^[0-9a-f-]{36}$/i.test(ref)) return Response.json({ received: true }); // payouts and other events: nothing to do yet
  const db = await getDb(); const [m] = await db.select().from(s.momoPayments).where(and(eq(s.momoPayments.provider, "bila"), eq(s.momoPayments.outsideId, ref)));
  if (!m) return Response.json({ received: true });
  const a = toOwner(m.kind) ? (await ownerAccounts(db)).find((x) => x.provider === "bila" && hasKeys(x)) ?? null : await momoAccount(db, m.schoolId);
  const secret = a?.provider === "bila" ? a.settings.webhookSecret : "";
  if (secret && !bilaSigned(secret, raw, { signature: req.headers.get("x-bila-signature"), timestamp: req.headers.get("x-bila-timestamp") })) return Response.json({ error: "The signature does not match." }, { status: 401 });
  if (m.status === "waiting") { const check = () => refresh(db, m, true).then(() => undefined, (e) => console.error("bila webhook", e)); try { after(check); } catch { await check(); } }
  return Response.json({ received: true });
}
