import Link from "next/link";
import type { Ctx } from "@/lib/core";
import { limitOf, monthUse } from "@/lib/ai";

/** The allowance left this month, as a bar. Everyone sees how much is used; the administrator also sees the money.
    Quiet: only once most of it is used (80% or more), so the chat isn't cluttered while plenty is left. */
export async function AiAllowance({ ctx, quiet = false }: { ctx: Ctx; quiet?: boolean }) {
  const { t } = ctx; const used = await monthUse(ctx.db, ctx.sid); const limit = limitOf(ctx.school, ctx.platform); const pct = limit > 0 ? Math.min(100, Math.round((used.cost / limit) * 100)) : 100;
  if (quiet && pct < 80) return null;
  return <div className="ai-use" id="ai-allowance" data-pct={pct}><div className="meter" role="img" aria-label={`${pct}%`}><i style={{ width: `${pct}%` }} /></div>
    <span className="small muted">{t("This month's AI allowance used")}: {pct}%{ctx.role === "admin" && <> · US${used.cost.toFixed(2)} / US${limit.toFixed(2)} · <Link href="/app/assistant/usage">{t("AI use")}</Link></>}</span></div>;
}

