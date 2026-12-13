import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { departmentSummary } from "@/lib/team";
export const metadata = { title: "Departments" };
/** The administrator sees every department. Everyone else goes straight to their own. */
export default async function Teams() {
  const ctx = await requireSchool(guard("team")); const { t } = ctx;
  if (ctx.role !== "admin") {
    const own = ctx.departmentId ?? ctx.headOf[0]; if (own) redirect(`/app/team/${own}`);
    return <><Head title={t("My department")} /><section className="card"><Empty><p>{t("You are not in a department yet. Ask the administrator to place you.")}</p></Empty></section></>;
  }
  const deps = await departmentSummary(ctx);
  return <><Head title={t("Department dashboards")}><Link className="btn" href="/app/staff-placement">{t("Place workers")}</Link><Link className="btn primary" href="/app/departments/new">{t("Add")}: {t("Department")}</Link></Head>
    {deps.length ? <div className="cards">{deps.map((d) => <Link key={d.id} href={`/app/team/${d.id}`} className="card stack-s dep-card">
      <h2>{d.name}</h2><p className="small muted">{t("Head of department")}: {d.head ?? t("Not set")}</p>
      <dl className="mini"><div><dt>{t("Workers")}</dt><dd>{d.workers}</dd></div><div><dt>{t("Present today")}</dt><dd>{d.present}</dd></div><div><dt>{t("Away today")}</dt><dd>{d.away}</dd></div></dl>
      {d.waiting > 0 && <span><Badge value="pending">{d.waiting} {t("leave requests waiting")}</Badge></span>}
    </Link>)}</div> : <section className="card"><Empty><p>{t("Nothing here yet.")}</p><Link className="btn primary" href="/app/staff-placement">{t("Add the usual departments and positions")}</Link></Empty></section>}</>;
}
