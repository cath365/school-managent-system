import { ALL_MODULES, CYCLES, MODULES } from "@/lib/access";
import { fmtMoney, fmtNum } from "@/lib/format";
import type { T } from "@/lib/i18n";
type Plan = { id: string; name: string; description: string | null; monthlyPrice: number; termPrice: number; yearlyPrice: number; studentLimit: number | null; modules: string[] };
export function PlanCards({ plans, currency, t, current, footer }: { plans: Plan[]; currency: string; t: T; current?: string | null; footer?: (p: Plan) => React.ReactNode }) {
  return <div className="plans">{plans.map((p) => <article key={p.id} className={`plan ${p.id === current ? "on" : ""}`}><div className="stack-s"><h3 style={{ fontSize: "1.2rem" }}>{p.name}{p.id === current && <> <span className="badge good">{t("Your plan")}</span></>}</h3><p className="muted">{p.description && t(p.description)}</p></div>
    <div><p className="price">{fmtMoney(p.monthlyPrice, currency)} <span className="small muted" style={{ fontWeight: 400 }}>{t("per month")}</span></p><p className="small muted">{fmtMoney(p.termPrice, currency)} {t("per term")} ({CYCLES.term.months} {t("months")}), {fmtMoney(p.yearlyPrice, currency)} {t("per year")}</p></div>
    <ul><li>{p.studentLimit ? `${t("Up to")} ${fmtNum(p.studentLimit)} ${t("active students")}` : t("Unlimited students")}</li><li>{t("Students, staff, parents, classes, notices and messages")}</li>{ALL_MODULES.filter((m) => p.modules.includes(m)).map((m) => <li key={m}>{t(MODULES[m])}</li>)}</ul>{footer?.(p)}</article>)}</div>;
}
