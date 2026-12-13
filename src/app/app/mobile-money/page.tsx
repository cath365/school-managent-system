import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { decideMomo, saveSchoolMomo } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";
import { MomoSetup, MomoTable } from "@/components/momo";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { PROVIDERS, momoAccount } from "@/lib/momo";
import { fmtMoney } from "@/lib/format";
export const metadata = { title: "Mobile money" };
export default async function MobileMoney() {
  const ctx = await requireSchool(guard("mobile-money")); const { t, db, sid } = ctx;
  const [account, rows] = await Promise.all([momoAccount(db, sid), db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, sid), eq(s.momoPayments.kind, "fee"))).orderBy(desc(s.momoPayments.createdAt)).limit(300)]);
  const ids = [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
  const invoices = Object.fromEntries((ids.length ? await db.select({ id: s.invoices.id, n: s.invoices.number }).from(s.invoices).where(inArray(s.invoices.id, ids)) : []).map((i) => [i.id, i.n]));
  const check = rows.filter((r) => r.provider === "manual" && r.status === "waiting"); const rest = rows.filter((r) => !check.includes(r));
  const on = account && account.provider in PROVIDERS ? PROVIDERS[account.provider as keyof typeof PROVIDERS] : null;
  const total = rows.filter((r) => r.status === "paid" && r.createdAt.toISOString().slice(0, 7) === ctx.today.slice(0, 7)).reduce((n, r) => n + r.amount, 0);
  return <><Head title={t("Mobile money")} />
    <section className="card"><dl className="facts"><div><dt>{t("Requests to phones")}</dt><dd>{on ? t(on.label) : t("Off")}{on && account!.provider !== "practice" && !account!.live ? ` (${t("test keys")})` : ""}</dd></div><div><dt>{t("Received by mobile money this month")}</dt><dd>{fmtMoney(total, ctx.school.currency)}</dd></div><div><dt>{t("To be checked")}</dt><dd>{check.length}</dd></div></dl>
      <p className="muted small" style={{ marginTop: ".75rem" }}>{t("Parents pay from the invoice: they type their number, approve the request on their phone with their PIN, and the receipt is made by itself. The accountant can also send the request from the invoice while the parent is at the office.")}</p></section>
    {check.length > 0 && <section className="card flush"><h2>{t("Payments parents reported")}</h2><MomoTable rows={check} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => false} empty="" extra={(m) => <div className="row" style={{ alignItems: "start" }}>
      <ActionForm action={decideMomo} confirm={t("Confirm that this money reached the school?")} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">{t("Confirm")}</Submit></ActionForm>
      <ActionForm action={decideMomo} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="reject" /><input name="note" placeholder={t("Why it is turned down")} aria-label={t("Why it is turned down")} style={{ width: 170 }} /><Submit className="btn danger slim">{t("Turn down")}</Submit></ActionForm></div>} /></section>}
    {ctx.role === "admin" && <section className="card"><h2>{t("Settings")}</h2><p className="muted small" style={{ marginBottom: "1rem" }}>{t("Choose the service your school receives money with and enter the keys it gave you. Not ready yet? Choose practice mode to try everything without real money.")}</p><MomoSetup account={account} action={saveSchoolMomo} t={t} /></section>}
    <section className="card flush"><h2>{t("Mobile money payments")}</h2><MomoTable rows={rest} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => true} empty={t("No mobile money payments yet.")} /></section></>;
}
