import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { decideMomo, saveSchoolCard, saveSchoolFlutterwave, saveSchoolMomo } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";
import { MomoSetup, MomoTable } from "@/components/momo";
import { Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { PROVIDERS, isFlwTestKey, isTestKey, momoAccount } from "@/lib/momo";
import { siteUrl } from "@/lib/social";
import { fmtMoney } from "@/lib/format";
export const metadata = { title: "Online payments" };
export default async function MobileMoney() {
  const ctx = await requireSchool(guard("mobile-money")); const { t, db, sid } = ctx;
  const [account, rows] = await Promise.all([momoAccount(db, sid), db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, sid), eq(s.momoPayments.kind, "fee"))).orderBy(desc(s.momoPayments.createdAt)).limit(300)]);
  const ids = [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
  const invoices = Object.fromEntries((ids.length ? await db.select({ id: s.invoices.id, n: s.invoices.number }).from(s.invoices).where(inArray(s.invoices.id, ids)) : []).map((i) => [i.id, i.n]));
  const check = rows.filter((r) => r.provider === "manual" && r.status === "waiting"); const rest = rows.filter((r) => !check.includes(r));
  const on = account && account.provider in PROVIDERS ? PROVIDERS[account.provider as keyof typeof PROVIDERS] : null;
  const total = rows.filter((r) => r.status === "paid" && r.createdAt.toISOString().slice(0, 7) === ctx.today.slice(0, 7)).reduce((n, r) => n + r.amount, 0);
  const cardState = account?.cardKey ? `${t("On")}${isTestKey(account.cardKey) ? ` (${t("test mode")})` : ""}` : t("Off");
  const flwState = account?.flwKey ? `${t("On")}${isFlwTestKey(account.flwKey) ? ` (${t("test mode")})` : ""}` : t("Off"); const site = await siteUrl(); const hook = `${site}/momo/flutterwave`;
  return <><Head title={t("Online payments")} />
    <section className="card"><dl className="facts"><div><dt>{t("Requests to phones")}</dt><dd>{on ? t(on.label) : t("Off")}{on && account!.provider !== "practice" && !account!.live ? ` (${t("test keys")})` : ""}</dd></div><div><dt>Flutterwave</dt><dd>{flwState}</dd></div><div><dt>{t("Card payments")}</dt><dd>{cardState}</dd></div><div><dt>{t("Received online this month")}</dt><dd>{fmtMoney(total, ctx.school.currency)}</dd></div><div><dt>{t("To be checked")}</dt><dd>{check.length}</dd></div></dl>
      <p className="muted small" style={{ marginTop: ".75rem" }}>{t("Parents pay from the invoice: they type their number, approve the request on their phone with their PIN, and the receipt is made by itself. The accountant can also send the request from the invoice while the parent is at the office.")} {t("Card payers type their card on Stripe's secure page and come back to the invoice.")}</p></section>
    {check.length > 0 && <section className="card flush"><h2>{t("Payments parents reported")}</h2><MomoTable rows={check} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => false} empty="" extra={(m) => <div className="row" style={{ alignItems: "start" }}>
      <ActionForm action={decideMomo} confirm={t("Confirm that this money reached the school?")} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">{t("Confirm")}</Submit></ActionForm>
      <ActionForm action={decideMomo} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="reject" /><input name="note" placeholder={t("Why it is turned down")} aria-label={t("Why it is turned down")} style={{ width: 170 }} /><Submit className="btn danger slim">{t("Turn down")}</Submit></ActionForm></div>} /></section>}
    {ctx.role === "admin" && <section className="card stack" id="flutterwave"><h2>{t("MTN, Airtel and Zamtel through Flutterwave")}</h2><p className="muted small">{t("Parents choose MTN, Airtel, Zamtel or a card on Flutterwave's secure page, and the money goes to your school's own Flutterwave account. Flutterwave's fee is added on top for the parent, so the school gets the whole fee.")}</p>
      <ol className="small muted" style={{ margin: 0, paddingLeft: "1.2rem" }}><li>{t("Open a free business account at flutterwave.com and finish their checks.")}</li><li>{t("In the Flutterwave dashboard, open Settings, then API keys, and copy the secret key.")}</li><li>{t("Paste it here and save. A test key (FLWSECK_TEST) lets you try it first with no real money.")}</li></ol>
      <ActionForm action={saveSchoolFlutterwave} resetOnOk><div className="fields"><Input label={t("Flutterwave secret key")} name="flwKey" type="password" autoComplete="off" placeholder={account?.flwKey ? t("Saved. Leave empty to keep it.") : "FLWSECK-…"} /></div>
        {account?.flwKey && <label className="check"><input type="checkbox" name="remove" /> {t("Turn Flutterwave payments off")}</label>}<div><Submit>{t("Save Flutterwave settings")}</Submit></div></ActionForm>
      {account?.flwKey && <p className="hint">{t("Optional: so payments are recorded even when a parent closes the page early, add this address under Settings, then Webhooks, in Flutterwave:")} <code>{hook}</code></p>}</section>}
    {ctx.role === "admin" && <section className="card"><h2>{t("Mobile money settings")}</h2><p className="muted small" style={{ marginBottom: "1rem" }}>{t("Choose the service your school receives money with and enter the keys it gave you. Not ready yet? Choose practice mode to try everything without real money.")}</p><MomoSetup account={account} action={saveSchoolMomo} t={t} />{account?.provider === "lenco" && <p className="hint">{t("Optional: so payments are recorded even when nobody keeps the invoice open, add this address as the webhook URL in the Lenco Pay part of your Lenco dashboard:")} <code>{`${site}/momo/lenco`}</code></p>}{account?.provider === "bila" && <p className="hint">{t("In your Bila dashboard, add this address as the webhook, then copy its signing secret into the settings above. Payments are then recorded even when nobody keeps the invoice open:")} <code>{`${site}/momo/bila`}</code></p>}</section>}
    {ctx.role === "admin" && <section className="card stack" id="cards"><h2>{t("Card payments (Stripe)")}</h2><p className="muted small">{t("Parents pay by Visa, Mastercard and other cards, and the money goes to your school's own Stripe account. Open a Stripe account, then copy its secret key from Developers → API keys. A test key (sk_test_) lets you try it with Stripe's test cards first.")}</p>
      <ActionForm action={saveSchoolCard} resetOnOk><div className="fields"><Input label={t("Stripe secret key")} name="cardKey" type="password" autoComplete="off" placeholder={account?.cardKey ? t("Saved. Leave empty to keep it.") : "sk_live_…"} /></div>
        {account?.cardKey && <label className="check"><input type="checkbox" name="remove" /> {t("Turn card payments off")}</label>}<div><Submit>{t("Save card settings")}</Submit></div></ActionForm></section>}
    <section className="card flush"><h2>{t("Online payments")}</h2><MomoTable rows={rest} t={t} tz={ctx.tz} lang={ctx.lang} invoices={invoices} follow={() => true} empty={t("No online payments yet.")} /></section></>;
}
