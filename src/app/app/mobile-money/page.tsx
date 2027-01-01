import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { decideMomo, joinBila, openBila, saveSchoolMomo } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";
import { BusinessName, FeeBalance, MomoTable } from "@/components/momo";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { businessName, feeAccount, feesOpen, momoAccount, ownerBila } from "@/lib/momo";
import { STAGES, currentMerchant, refreshMerchant } from "@/lib/merchants";
import { agreementFor, percentAtOnce } from "@/lib/commission";
import { fmtMoney } from "@/lib/format";
export const metadata = { title: "Online payments" };
export default async function MobileMoney() {
  const ctx = await requireSchool(guard("mobile-money")); const { t, db, sid } = ctx;
  const [account, rows] = await Promise.all([ctx.role === "admin" ? refreshMerchant(db, sid) : momoAccount(db, sid), db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, sid), eq(s.momoPayments.kind, "fee"))).orderBy(desc(s.momoPayments.createdAt)).limit(300)]);
  const ids = [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
  const invoices = Object.fromEntries((ids.length ? await db.select({ id: s.invoices.id, n: s.invoices.number }).from(s.invoices).where(inArray(s.invoices.id, ids)) : []).map((i) => [i.id, i.n]));
  const check = rows.filter((r) => r.provider === "manual" && r.status === "waiting"); const rest = rows.filter((r) => !check.includes(r));
  const fees = await feeAccount(db, account); const name = businessName(account); const kwacha = ctx.school.currency === "ZMW";
  const bila = await ownerBila(db); const merchant = currentMerchant(account, bila); const offered = feesOpen(bila) && kwacha && account?.provider === "bila";
  const firstPaid = rows.findLast((r) => r.merchant && r.status === "paid"); const isNew = !firstPaid || firstPaid.createdAt.getTime() > Date.now() - 30 * 86_400_000;
  const percent = offered && !merchant && ctx.role === "admin" ? percentAtOnce(await agreementFor(db, sid, ctx.today)) : 0;
  const state = !fees ? t(!name ? "Off" : offered ? STAGES[merchant?.status ?? "gone"] ?? "Not finished yet" : "Not open yet") : fees.provider === "practice" ? t("Practice (no real money)") : `${t("On")}${fees.live ? "" : ` (${t("test mode")})`}`;
  const total = rows.filter((r) => r.status === "paid" && r.createdAt.toISOString().slice(0, 7) === ctx.today.slice(0, 7)).reduce((n, r) => n + r.amount, 0);
  return <><Head title={t("Online payments")} />
    <section className="card"><dl className="facts"><div><dt>{t("Business name")}</dt><dd>{name ?? t("Not given yet")}</dd></div><div><dt>{t("Paying by phone")}</dt><dd>{state}</dd></div><div><dt>{t("Received online this month")}</dt><dd>{fmtMoney(total, ctx.school.currency)}</dd></div><div><dt>{t("To be checked")}</dt><dd>{check.length}</dd></div></dl>
      <p className="muted small" style={{ marginTop: ".75rem" }}>{t("Parents pay from the invoice: they type their number, approve the request on their phone with their PIN, and the receipt is made by itself. The accountant can also send the request from the invoice while the parent is at the office.")}</p></section>
    {check.length > 0 && <section className="card flush"><h2>{t("Payments parents reported")}</h2><MomoTable rows={check} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => false} empty="" extra={(m) => <div className="row" style={{ alignItems: "start" }}>
      <ActionForm action={decideMomo} confirm={t("Confirm that this money reached the school?")} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">{t("Confirm")}</Submit></ActionForm>
      <ActionForm action={decideMomo} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="reject" /><input name="note" placeholder={t("Why it is turned down")} aria-label={t("Why it is turned down")} style={{ width: 170 }} /><Submit className="btn danger slim">{t("Turn down")}</Submit></ActionForm></div>} /></section>}
    {ctx.role === "admin" && <section className="card stack" id="business-name"><h2>{t("Your business name")}</h2><p className="muted small">{t("Parents pay with MTN, Airtel or Zamtel, and see this name when they pay you.")}</p>
      {!kwacha ? <p className="note">{t("Paying by phone works in Kwacha (ZMW) only, and your school uses another currency.")}</p> : !fees && !feesOpen(bila) && <p className="note">{t("Paying fees by phone isn't open yet. Save your name now, and set up the rest as soon as it opens.")}</p>}
      <BusinessName account={account} suggest={ctx.school.name.slice(0, 40)} action={saveSchoolMomo} t={t} /></section>}
    {ctx.role === "admin" && offered && <section className="card stack" id="fee-balance"><h2>{t("Where your fees are paid")}</h2>{bila && !bila.live && <p className="note">{t("Test mode: no real money moves.")}</p>}
      {ctx.supportBy ? <p className="note">{t("Only the school's own administrator can open this, not a support visit.")}</p> : <FeeBalance merchant={merchant} school={ctx.school} percent={percent} platform={ctx.platform.name} fresh={isNew} join={joinBila} open={openBila} t={t} />}</section>}
    <section className="card flush"><h2>{t("Online payments")}</h2><MomoTable rows={rest} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => true} empty={t("No online payments yet.")} /></section></>;
}
