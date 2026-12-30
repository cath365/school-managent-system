import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { decideMomo, saveSchoolMomo } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";
import { BusinessName, MomoTable } from "@/components/momo";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { businessName, feeAccount, momoAccount } from "@/lib/momo";
import { fmtMoney } from "@/lib/format";
export const metadata = { title: "Online payments" };
export default async function MobileMoney() {
  const ctx = await requireSchool(guard("mobile-money")); const { t, db, sid } = ctx;
  const [account, rows] = await Promise.all([momoAccount(db, sid), db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, sid), eq(s.momoPayments.kind, "fee"))).orderBy(desc(s.momoPayments.createdAt)).limit(300)]);
  const ids = [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
  const invoices = Object.fromEntries((ids.length ? await db.select({ id: s.invoices.id, n: s.invoices.number }).from(s.invoices).where(inArray(s.invoices.id, ids)) : []).map((i) => [i.id, i.n]));
  const check = rows.filter((r) => r.provider === "manual" && r.status === "waiting"); const rest = rows.filter((r) => !check.includes(r));
  const fees = await feeAccount(db, account); const name = businessName(account); const kwacha = ctx.school.currency === "ZMW";
  const state = !fees ? t(name ? "Not open yet" : "Off") : fees.provider === "practice" ? t("Practice (no real money)") : `${t("On")}${fees.live ? "" : ` (${t("test mode")})`}`;
  const total = rows.filter((r) => r.status === "paid" && r.createdAt.toISOString().slice(0, 7) === ctx.today.slice(0, 7)).reduce((n, r) => n + r.amount, 0);
  return <><Head title={t("Online payments")} />
    <section className="card"><dl className="facts"><div><dt>{t("Business name")}</dt><dd>{name ?? t("Not given yet")}</dd></div><div><dt>{t("Paying by phone")}</dt><dd>{state}</dd></div><div><dt>{t("Received online this month")}</dt><dd>{fmtMoney(total, ctx.school.currency)}</dd></div><div><dt>{t("To be checked")}</dt><dd>{check.length}</dd></div></dl>
      <p className="muted small" style={{ marginTop: ".75rem" }}>{t("Parents pay from the invoice: they type their number, approve the request on their phone with their PIN, and the receipt is made by itself. The accountant can also send the request from the invoice while the parent is at the office.")}</p></section>
    {check.length > 0 && <section className="card flush"><h2>{t("Payments parents reported")}</h2><MomoTable rows={check} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => false} empty="" extra={(m) => <div className="row" style={{ alignItems: "start" }}>
      <ActionForm action={decideMomo} confirm={t("Confirm that this money reached the school?")} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">{t("Confirm")}</Submit></ActionForm>
      <ActionForm action={decideMomo} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="reject" /><input name="note" placeholder={t("Why it is turned down")} aria-label={t("Why it is turned down")} style={{ width: 170 }} /><Submit className="btn danger slim">{t("Turn down")}</Submit></ActionForm></div>} /></section>}
    {ctx.role === "admin" && <section className="card stack" id="business-name"><h2>{t("Your business name")}</h2><p className="muted small">{t("This is all you set up. Parents pay with MTN, Airtel or Zamtel, and see this name when they pay you.")}</p>
      {!kwacha ? <p className="note">{t("Paying by phone works in Kwacha (ZMW) only, and your school uses another currency.")}</p> : !fees && <p className="note">{t("Paying fees by phone isn't open yet. Save your name now, and parents can pay as soon as it opens.")}</p>}
      <BusinessName account={account} suggest={ctx.school.name.slice(0, 40)} action={saveSchoolMomo} t={t} /></section>}
    <section className="card flush"><h2>{t("Online payments")}</h2><MomoTable rows={rest} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => true} empty={t("No online payments yet.")} /></section></>;
}
