import Link from "next/link";
import { saveFinanceSettings } from "@/app/actions/oversight";
import { ActionForm, Submit } from "@/components/client";
import { Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { fmtMoment, fmtMoney } from "@/lib/format";
import { getSettings, maySetLimits, proprietors } from "@/lib/approvals";
export const metadata = { title: "Approval limits and alerts" };

/** The school's own approval limits and alert thresholds. Set by the proprietor once the school has one, otherwise by the administrator. */
export default async function FinanceSettings() {
  const ctx = await requireSchool(guard("finance-settings")); const { t } = ctx; const [x, may, props] = await Promise.all([getSettings(ctx.db, ctx.sid), maySetLimits(ctx), proprietors(ctx.db, ctx.sid)]);
  const cur = ctx.school.currency; const v = (n: number | null) => (n === null ? "" : String(n)); const off = !may.ok;
  return <><Head title={t("Approval limits and alerts")} />
    <p className="muted">{t("These are your school's own rules. Nobody outside the school, platform support included, can change them or approve your expenses.")} {props.length ? `${t("Proprietor")}: ${props.map((p) => p.name).join(", ")}.` : <>{t("The school has no proprietor login yet.")} {ctx.role === "admin" && <Link href="/app/users#proprietor">{t("Add one under Logins")}</Link>}</>}</p>
    {off && <p className="note">{t(may.why!)}</p>}
    <ActionForm action={saveFinanceSettings}>
      <section className="card stack"><h2>{t("Expense approvals")}</h2>
        <label className="check"><input type="checkbox" name="approvalsOn" defaultChecked={x.approvalsOn} disabled={off} /> {t("Expenses need approval before they are paid")}</label>
        <p className="hint">{t("While this is off, a new expense is recorded as paid as soon as it is added, as before. Purchase requests always need approval.")}</p>
        <div className="fields">
          <Input label={`${t("An accountant may approve up to")} (${cur})`} name="accountantLimit" inputMode="decimal" defaultValue={v(x.accountantLimit)} disabled={off} hint={t("0: accountants approve nothing themselves.")} />
          <Input label={`${t("An administrator may approve up to")} (${cur})`} name="adminLimit" inputMode="decimal" defaultValue={v(x.adminLimit)} disabled={off} hint={t("Above this, the proprietor approves. Leave empty for no limit.")} />
        </div>
        <label className="check"><input type="checkbox" name="selfApproval" defaultChecked={x.selfApproval} disabled={off} /> {t("Someone may approve an expense they asked for themselves")}</label>
        <p className="hint">{t("Leave this off unless the school has only one person who approves.")}</p>
      </section>
      <section className="card stack"><h2>{t("Alerts for the proprietor")}</h2><p className="muted small">{t("Leave a box empty to turn that alert off.")}</p>
        <div className="fields">
          <Input label={`${t("Tell the proprietor of every expense from")} (${cur})`} name="largeExpense" inputMode="decimal" defaultValue={v(x.largeExpense)} disabled={off} />
          <Input label={t("Unusually high: times the usual expense of its category")} name="unusualTimes" inputMode="decimal" defaultValue={v(x.unusualTimes)} disabled={off} hint={t("Compared with the paid expenses of the same category in the year before. Needs at least 5 to compare with.")} />
          <Input label={t("Overdue fees: share of what was billed this year (%)")} name="overduePercent" inputMode="numeric" defaultValue={v(x.overduePercent)} disabled={off} />
          <Input label={t("Payments not checked after this many days")} name="waitingDays" inputMode="numeric" defaultValue={v(x.waitingDays)} disabled={off} />
        </div>
      </section>
      {!off && <div><Submit>{t("Save")}</Submit></div>}
    </ActionForm>
    {x.updatedBy && <p className="muted small">{t("Last changed by")} {x.updatedBy}, {fmtMoment(x.updatedAt, ctx.tz, ctx.lang)}. {t("Every change is kept in the financial activity history.")}</p>}
    <p className="muted small">{t("Example")}: {fmtMoney(x.accountantLimit, cur)} → {t("Accountant")}; {x.adminLimit === null ? t("anything above it → Administrator") : `${fmtMoney(x.adminLimit, cur)} → ${t("Administrator")}; ${t("above it")} → ${t("Proprietor")}`}.</p>
  </>;
}
