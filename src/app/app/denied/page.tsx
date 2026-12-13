import Link from "next/link";
import { requireSchool } from "@/lib/core";
export default async function Denied({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const ctx = await requireSchool({ evenIfClosed: true }); const { t } = ctx; const plan = (await searchParams).plan;
  return <div className="card stack"><h1>{t(plan ? "This isn't in your plan" : "You can't open this page")}</h1>
    <p>{t(plan ? "Your school's current plan doesn't include this feature." : "Your login doesn't have access to it. Ask the administrator if you need it.")}</p>
    <div className="row">{plan && ctx.role === "admin" && <Link className="btn primary" href="/app/subscription">{t("See plans")}</Link>}<Link className="btn" href="/app">{t("Go to the dashboard")}</Link></div></div>;
}
