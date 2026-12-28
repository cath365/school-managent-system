import { Head, Table } from "@/components/ui";
import { AiAllowance } from "@/components/ai-allowance";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { AI_KINDS, recentUses, type AiKind } from "@/lib/ai";
import { ROLE_LABEL } from "@/lib/access";
import { fmtMoment } from "@/lib/format";
export const metadata = { title: "AI use" };

/** Everything asked of the AI at this school, newest first, and what it cost. */
export default async function Usage() {
  const ctx = await requireSchool(guard("assistant/usage")); const { t } = ctx; const rows = await recentUses(ctx.db, ctx.sid, 200);
  return <><Head title={t("AI use")} back="/app/assistant" backLabel={t("AI assistant")} />
    <p className="muted">{t("What staff asked the AI, and what it cost. The allowance starts again on the 1st of each month. To get more, ask the platform owner.")}</p>
    <AiAllowance ctx={ctx} />
    <section className="card flush"><Table head={[t("When"), t("Who"), t("For"), t("What was asked"), { num: t("Cost") }]} empty={t("Nobody has used the AI yet.")}
      rows={rows.map((r) => [fmtMoment(r.createdAt, ctx.tz, ctx.lang), <span key="w">{r.userName} <span className="muted small">{t(ROLE_LABEL[r.role] ?? r.role)}</span></span>, t(AI_KINDS[r.kind as AiKind] ?? r.kind), <span key="a" className="pre small">{r.asked}</span>, `US$${r.cost.toFixed(3)}`])} /></section></>;
}
