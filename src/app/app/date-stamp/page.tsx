import type { ReactNode } from "react";
import { and, asc, eq, ne } from "drizzle-orm";
import { s } from "@/db";
import { saveStamp } from "@/app/actions/papers";
import { buyDesign } from "@/app/actions/designs";
import { payPurchaseByCard, payPurchaseByPhone } from "@/app/actions/momo";
import { ByHand } from "@/components/by-hand";
import { PayNow } from "@/components/pay-now";
import { payNowFor, payNowWords } from "@/lib/purchases";
import { ActionForm, Submit } from "@/components/client";
import { StampEditor } from "@/components/stamp-editor";
import { Head, Letterhead } from "@/components/ui";
import { Certificate } from "@/components/certificate";
import { ReportCard } from "@/components/report-card";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney } from "@/lib/format";
import { PROVIDERS, ownerAccounts, type Provider } from "@/lib/momo";
import { guard } from "@/lib/nav";
import { CERT_WORDING, certOptions, designPrices } from "@/lib/papers";
import { certWords, paperSchool, reportWords, sampleReport, sampleVars, schoolStamp } from "@/lib/report";
import { INKS, SHAPES, stampDay, type Paper } from "@/lib/stamp";
export const metadata = { title: "Date stamp" };
export default async function DateStampPage() {
  const ctx = await requireSchool(guard("date-stamp")); const { t } = ctx; const { stamp, time } = await schoolStamp(ctx); const price = fmtMoney(designPrices(ctx.platform.designPrices, ctx.platform.currency).stamp, ctx.platform.currency);
  const [[waiting], accounts] = await Promise.all([ctx.db.select({ id: s.designPurchases.id }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, ctx.sid), eq(s.designPurchases.item, "stamp"), eq(s.designPurchases.status, "pending"))), ownerAccounts(ctx.db)]);
  const papers = await stampPapers(ctx);
  const now = ctx.role === "admin" && !waiting ? await payNowFor(ctx, ["stamp"]) : null; const direct = !!now && (now.networks.length > 0 || now.card); const nw = payNowWords(t);
  const until = time.until ? fmtDay(time.until, ctx.lang) : ""; const soon = time.until && time.active && (new Date(time.until).getTime() - new Date(ctx.today).getTime()) / 864e5 <= 14; const pay = accounts.filter((a) => a.numbers);
  const status = time.state === "new" ? t("Free for the first 3 months, counted from the day you first save your stamp.") : time.state === "free" ? `${t("Free until")} ${until}. ${t("After that")}: ${price} ${t("for every 3 months.")}` : time.state === "paid" ? `${t("Paid until")} ${until}.` : `${t("Your stamp's time ended on")} ${until}. ${t("It no longer appears on your papers.")}`;
  return <><Head title={t("Date stamp")} /><p className="muted">{t("Type your details once. Every time the stamp is used, it shows the date of that day by itself.")}</p>
    <section className={`card stack-s ${time.active ? "" : "buy"}`} id="buy"><p className={time.active && !soon ? "" : "note"}><b>{status}</b></p>
      {(!time.active || soon || time.state === "free") && (waiting ? <p className="note">{t("We are checking your payment. Three more months are added as soon as it is confirmed.")}</p> : (!time.active || soon) && <>{direct && <PayNow data={now!} phone={payPurchaseByPhone} card={payPurchaseByCard} items={[{ id: "stamp", label: t("Date stamp, 3 months"), price }]} back="/app/date-stamp" w={nw} />}<ByHand fold={direct} label={nw.other}><ActionForm action={buyDesign} resetOnOk><input type="hidden" name="item" value="stamp" /><p>{t("Three more months cost")} <b>{price}</b>. {t("Send the money to one of these numbers, then type in the transaction number here.")}</p>{pay.length > 0 && <dl className="facts">{pay.map((a) => <div key={a.id}><dt>{t(PROVIDERS[a.provider as Provider].label)}</dt><dd>{a.numbers}{a.settings.receiveName && <><br /><span className="muted small">{a.settings.receiveName}</span></>}</dd></div>)}</dl>}{ctx.platform.paymentInstructions && <p className="pre small">{ctx.platform.paymentInstructions}</p>}<div className="fields"><div><label htmlFor="b-ref">{t("Payment reference")}<span className="req" aria-hidden> *</span></label><input id="b-ref" name="reference" required maxLength={100} /><p className="hint">{t("Transaction or slip number")}</p></div><div><label htmlFor="b-proof">{t("Photo of the receipt")}</label><input id="b-proof" type="file" name="proof" accept="image/*,application/pdf" /></div></div><div><Submit>{t("Send payment details")}</Submit></div></ActionForm></ByHand></>)}</section>
    <StampEditor start={stamp} day={stampDay(ctx.today, ctx.lang)} ended={!time.active} action={saveStamp} inks={Object.fromEntries(Object.entries(INKS).map(([k, v]) => [k, t(v.label)]))} shapes={Object.fromEntries(Object.entries(SHAPES).map(([k, v]) => [k, t(v)]))} papers={papers} names={{ receipts: t("Receipt"), reports: t("Report card"), certificates: t("Certificate"), letters: t("Letter certificate") }}
      w={{ details: t("Your details"), top: t("Around the top"), topHint: t("Usually the school's name"), bottom: t("Around the bottom"), bottomHint: t("For example your town, P.O. Box or phone"), office: t("Office"), officeHint: t("Optional, for example: Accounts office"), label: t("Word under the date"), labelHint: t("Optional, for example: Received or Approved. Receipts always say Paid."), shape: t("Shape"), ink: t("Ink"), where: t("Stamp these by themselves"), whereHint: t("Each one shows its own date: a receipt the day of the payment, a report card the day it is printed, a certificate the date written on it."), receipts: t("Receipts"), reports: t("Report cards"), certificates: t("Certificates, when no photo of a stamp was added"), save: t("Save the stamp"), today: t("Today it looks like this:"), download: t("Save as a picture"), print: t("Print"), downloadHint: t("A picture of today's stamp, to put in a letter, a document or a WhatsApp message."), file: `${t("Date stamp")} ${ctx.today}`, sample: t("SAMPLE"), ended: t("Pay for three more months to print and save the stamp again."), placeTitle: t("Where the stamp goes"), placeHint: t("Choose a paper, then tap where the stamp should go, or drag the stamp. Each paper keeps its own place. Press Save when you are done."), notOn: t("This paper is not stamped yet. Tick it under Stamp these by themselves."), size: t("Size"), turn: t("Tilt"), reset: t("Put it back where it was"), keys: t("The stamp. Use the arrow keys to move it."), keysHint: t("You can also click the stamp and move it with the arrow keys."), paid: t("PAID") }} /></>;
}

/** The school's own papers, filled with made-up details, to place the stamp on. */
async function stampPapers(ctx: Awaited<ReturnType<typeof requireSchool>>): Promise<Record<Paper, ReactNode>> {
  const { t } = ctx; const school = paperSchool(ctx), w = certWords(ctx), vars = sampleVars(ctx); const pick = (letter: boolean) => ctx.db.select().from(s.certificates).where(and(eq(s.certificates.schoolId, ctx.sid), letter ? eq(s.certificates.template, "letter") : ne(s.certificates.template, "letter"))).orderBy(asc(s.certificates.createdAt)).limit(1);
  const [[cert], [letter]] = await Promise.all([pick(false), pick(true)]);
  const paper = (c: { template: string; color: string; heading: string; body: string; signatory: string | null; signatory2: string | null; options?: unknown }) => <Certificate template={c.template} color={c.color} school={school} heading={c.heading} body={c.body} signs={[c.signatory ?? t("Head of school"), c.signatory2]} vars={vars} w={w} options={certOptions(c.options)} dateStamp={<span />} />;
  const made = (key: string) => { const x = CERT_WORDING.find((c) => c.key === key)!; return { template: x.template, color: "green", heading: t(x.heading), body: t(x.body), signatory: null, signatory2: null }; };
  const money = fmtMoney(450, ctx.school.currency);
  return {
    receipts: <article className="paper"><Letterhead school={ctx.school}><b>RCT-0042</b></Letterhead><h1 style={{ textAlign: "center" }}>{t("Payment receipt")}</h1>
      <dl className="facts"><div><dt>{t("Received for")}</dt><dd>Chanda Mwale (0142)</dd></div><div><dt>{t("Invoice")}</dt><dd>{t("School fees")} (INV-0042)</dd></div><div><dt>{t("Date")}</dt><dd>{fmtDay(ctx.today, ctx.lang)}</dd></div><div><dt>{t("Paid by")}</dt><dd>{t("Cash")}</dd></div><div><dt>{t("Amount")}</dt><dd style={{ fontSize: "1.5rem", fontWeight: 700 }}>{money}</dd></div><div><dt>{t("Balance on this invoice today")}</dt><dd>{fmtMoney(0, ctx.school.currency)}</dd></div></dl>
      <div className="sign"><div>{t("Received by")}: {ctx.user.name}</div></div></article>,
    reports: <ReportCard look={ctx.school.reportStyle} school={school} d={sampleReport(ctx)} w={reportWords(ctx)} stamp={<span />} />,
    certificates: paper(cert ?? made("completion")), letters: paper(letter ?? made("character")),
  };
}
