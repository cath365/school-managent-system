import { Badge, Table } from "@/components/ui";
import { fmtDay, fmtMoment, fmtMoney } from "@/lib/format";
import { PAY_METHODS, STATES, leftCents, monthName, stateOf, statementView } from "@/lib/statements";
import { fromCents } from "@/lib/cents";

/* A platform statement as a page that prints well, shown the same way to the school and to the platform owner. */
type T = (s: string) => string;
type View = NonNullable<Awaited<ReturnType<typeof statementView>>>;
const TONE: Record<string, string> = { issued: "pending", overdue: "overdue", settled: "paid", cancelled: "cancelled" };
const PAY_TONE: Record<string, string> = { pending: "pending", approved: "paid", rejected: "rejected", cancelled: "cancelled" };
export const PAY_STATES: Record<string, string> = { pending: "Being checked", approved: "Confirmed", rejected: "Turned down", cancelled: "Taken back" };
const KIND: Record<string, string> = { charge: "Commission", adjustment: "Adjustment", credit: "Credit brought forward" };
const SOURCE: Record<string, string> = { owner: "Recorded by the platform", school: "Reported by the school", online: "Paid online" };

export const StateBadge = ({ st, t }: { st: { status: string; dueOn: string }; t: T }) => { const k = stateOf(st); return <Badge value={TONE[k]}>{t(STATES[k])}</Badge>; };

export function StatementPaper({ v, t, lang, platform }: { v: View; t: T; lang: string; platform: { name: string; supportEmail?: string | null; supportPhone?: string | null } }) {
  const { st, school } = v; const money = (n: number) => fmtMoney(n, st.currency); const left = fromCents(leftCents(st));
  return <article className="paper">
    <div className="row between" style={{ alignItems: "start" }}><div><h2 style={{ margin: 0 }}>{platform.name}</h2><p className="muted small">{[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</p></div><div style={{ textAlign: "right" }}><b>{st.number}</b><br /><StateBadge st={st} t={t} /></div></div>
    <h1 style={{ textAlign: "center" }}>{t("Platform commission statement")}</h1>
    {st.status === "cancelled" && <p className="note bad">{t("This statement was cancelled.")} {st.cancelReason}</p>}
    <dl className="facts"><div><dt>{t("For")}</dt><dd>{school.name}</dd></div><div><dt>{t("Month")}</dt><dd>{monthName(st.month, lang)}</dd></div><div><dt>{t("Issued on")}</dt><dd>{fmtDay(st.issuedOn, lang)}</dd></div><div><dt>{t("Due on")}</dt><dd>{fmtDay(st.dueOn, lang)}</dd></div><div><dt>{t("Payments billed")}</dt><dd>{st.payments}</dd></div><div><dt>{t("Left to pay")}</dt><dd><b>{money(Math.max(0, left))}</b></dd></div></dl>
    <p className="muted small">{t("The commission on the school fees your school received online in this month, as agreed with the platform. School fees went straight to your school's own account; this is only the platform's share. Refunds and cancelled receipts after a statement show on the next one.")}</p>
    <Table head={[t("Date"), t("What"), t("Kind"), { num: t("Amount") }]} empty={t("Nothing billed.")} rows={v.lines.map((l) => [l.paidOn ? fmtDay(l.paidOn, lang) : "", l.detail, t(KIND[l.kind] ?? l.kind), money(l.amount)])} />
    <div className="scroll" style={{ marginTop: ".75rem" }}><table><tfoot>
      <tr><td>{t("Commission this month")}</td><td className="num">{money(st.charges)}</td></tr>
      {st.adjustments !== 0 && <tr><td>{t("Adjustments to earlier statements")}</td><td className="num">{money(st.adjustments)}</td></tr>}
      {st.credit !== 0 && <tr><td>{t("Credit brought forward")}</td><td className="num">{money(st.credit)}</td></tr>}
      <tr><td><b>{t("Total")}</b></td><td className="num"><b>{money(st.total)}</b></td></tr>
      <tr><td>{t("Paid")}</td><td className="num">{money(st.paid)}</td></tr>
      <tr><td><b>{left < 0 ? t("Credit for the next statement") : t("Left to pay")}</b></td><td className="num"><b>{money(Math.abs(left))}</b></td></tr>
    </tfoot></table></div>
    {st.note && <p className="small">{t(st.note)}</p>}
  </article>;
}

export function PaymentTable({ v, t, tz, lang, act }: { v: View; t: T; tz: string; lang: string; act?: (p: View["pays"][number]) => React.ReactNode }) {
  const money = (n: number) => fmtMoney(n, v.st.currency);
  return <Table head={[t("Date"), t("Paid by"), t("Reference"), t("How it came"), { num: t("Amount") }, t("Status"), ...(act ? [""] : [])]} empty={t("No payments yet.")}
    rows={v.pays.map((p) => [<span key="d" style={{ whiteSpace: "nowrap" }}>{fmtDay(p.paidOn, lang)}<br /><span className="muted small">{fmtMoment(p.createdAt, tz, lang)}</span></span>, t(PAY_METHODS[p.method] ?? p.method), p.reference, <span key="w">{t(SOURCE[p.source] ?? p.source)}{p.userName && <><br /><span className="muted small">{p.userName}</span></>}</span>,
      money(p.amount), <span key="s"><Badge value={PAY_TONE[p.status]}>{t(PAY_STATES[p.status])}</Badge>{p.note && <><br /><span className="small">{p.note}</span></>}</span>, ...(act ? [act(p)] : [])])} />;
}
