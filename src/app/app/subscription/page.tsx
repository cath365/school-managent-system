import { and, asc, count, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { payRent } from "@/app/actions/school";
import { ActionForm, Submit } from "@/components/client";
import { PlanCards } from "@/components/plans";
import { Badge, Field, Head, Input, Select, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { CYCLES, type Cycle } from "@/lib/access";
import { fmtMoney, fmtMoment } from "@/lib/format";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Subscription" };
const STATE: Record<string, string> = { trial: "Free trial", active: "Active", grace: "Payment due", expired: "Ended", suspended: "Paused" };
export default async function Subscription() {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); const { t, db, rent, platform, school } = ctx; const date = (d: Date | null) => fmtMoment(d, ctx.tz, ctx.lang, false);
  const [plans, pays, [{ n }]] = await Promise.all([db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.sort)), db.select().from(s.rentPayments).where(eq(s.rentPayments.schoolId, ctx.sid)).orderBy(desc(s.rentPayments.createdAt)), db.select({ n: count() }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")))]);
  const waiting = pays.some((p) => p.status === "pending"); const cycles = Object.entries(CYCLES).map(([k, v]) => ({ id: k, label: `${t(v.label)} (${v.months} ${t(v.months === 1 ? "month" : "months")})` })); const label: Record<string, string> = { pending: "Being checked", approved: "Confirmed", rejected: "Rejected" };
  return <><Head title={t("Subscription")} />
    <section className="card"><dl className="facts"><div><dt>{t("Status")}</dt><dd><Badge value={rent.state}>{t(STATE[rent.state])}</Badge></dd></div><div><dt>{t("Plan")}</dt><dd>{ctx.plan?.name ?? t("No plan chosen yet")}</dd></div><div><dt>{t(rent.open ? "Open until" : "Ended on")}</dt><dd>{date(rent.end)}</dd></div><div><dt>{t("Active students")}</dt><dd>{n}{rent.state !== "trial" && ctx.plan?.studentLimit ? ` / ${ctx.plan.studentLimit}` : ""}</dd></div></dl></section>
    <section><h2>{t("Plans")}</h2><PlanCards plans={plans} currency={platform.currency} t={t} current={school.planId} /></section>
    <div className="grid-2"><section className="card stack"><h2>{t("How to pay")}</h2><p className="pre">{platform.paymentInstructions || `${t("Please contact us for the payment details.")} ${[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}`}</p><p className="muted small">{t("Paying early is safe: new time is added after the time you already have.")}</p></section>
      <section className="card"><h2>{t("Tell us about your payment")}</h2>{rent.state === "suspended" ? <p>{t("This school's account is paused")}. {t("Please contact us to open it again.")}</p> : waiting ? <p className="note">{t("We are checking your payment. You will see the result below.")}</p> : <ActionForm action={payRent}><div className="fields"><Select label={t("Plan")} name="plan" options={plans.map((p) => ({ id: p.id, label: p.name }))} defaultValue={school.planId ?? ""} blank={t("Choose")} required /><Select label={t("Pay for")} name="cycle" options={cycles} defaultValue="term" /><Select label={t("Paid by")} name="method" options={Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, t(v)]))} defaultValue="mobile" /><Input label={t("Payment reference")} name="reference" required hint={t("Transaction or slip number")} /><Field label={t("Photo of the receipt")} hint={t("Optional. Up to 4 MB")} id="proof"><input id="proof" name="proof" type="file" accept="image/*,application/pdf" /></Field></div><div><Submit>{t("Send payment details")}</Submit></div></ActionForm>}</section></div>
    <section className="card flush"><h2>{t("Payment history")}</h2><Table head={[t("Date"), t("Plan"), t("Paid for"), { num: t("Amount") }, t("Reference"), t("Covers"), t("Status")]} empty={t("No payments yet.")} rows={pays.map((p) => [date(p.createdAt), p.planName, t(CYCLES[p.cycle as Cycle]?.label ?? p.cycle), fmtMoney(p.amount, p.currency), p.reference, p.periodEnd ? `${date(p.periodStart)} – ${date(p.periodEnd)}` : "", <span key="s"><Badge value={p.status}>{t(label[p.status])}</Badge>{p.note && <><br /><span className="small">{p.note}</span></>}</span>])} /></section></>;
}
