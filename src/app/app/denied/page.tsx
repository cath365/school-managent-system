import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { Lock } from "lucide-react";
import { s } from "@/db";
import { MODULES, type Module } from "@/lib/access";
import { requireSchool } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { navFor } from "@/lib/nav";
export default async function Denied({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const ctx = await requireSchool({ evenIfClosed: true }); const { t } = ctx; const { plan } = await searchParams; const home = <Link className="btn" href="/app">{t("Go to the dashboard")}</Link>;
  const part = plan && Object.hasOwn(MODULES, plan) ? (plan as Module) : null;
  if (!part) return <div className="card stack"><h1>{t("You can't open this page")}</h1><p>{t("Your login doesn't have access to it. Ask the administrator if you need it.")}</p><div className="row">{home}</div></div>;
  if (ctx.has(part)) redirect("/app"); // an old link: the plan has it now
  if (ctx.role !== "admin") return <div className="card stack"><h1>{t("This isn't in your plan")}</h1><p>{t("Your school's current plan doesn't include this feature.")}</p><div className="row">{home}</div></div>;
  const plans = (await ctx.db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.sort))).filter((p) => p.modules.includes(part));
  const opens = navFor(ctx, true).flatMap((g) => g.items.filter((i) => i.locked === part).map((i) => i.label));
  return <div className="card stack"><h1 className="row"><Lock size={26} aria-hidden /> {t(MODULES[part])}</h1>
    <p>{t("Your school's current plan doesn't include this feature.")}{ctx.plan && <> {t("Your plan")}: <b>{ctx.plan.name}</b>.</>}</p>
    {opens.length > 0 && <div><h2>{t("What it opens")}</h2><ul className="bullets">{opens.map((x) => <li key={x}>{t(x)}</li>)}</ul></div>}
    {plans.length > 0 && <div><h2>{t("Plans that include it")}</h2><ul className="bullets">{plans.map((p) => <li key={p.id}><b>{p.name}</b>, {fmtMoney(p.monthlyPrice, ctx.platform.currency)} {t("per month")}</li>)}</ul></div>}
    <p className="muted">{t("Anything you saved there before is kept, and opens again when your plan includes it.")}</p>
    <div className="row"><Link className="btn primary" href="/app/subscription">{t("See plans")}</Link>{home}</div></div>;
}
