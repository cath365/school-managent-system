import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Activity log" };
export default async function Activity({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requireSchool(guard("activity")); const { t } = ctx; const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1); const rows = await ctx.db.select().from(s.auditLog).where(eq(s.auditLog.schoolId, ctx.sid)).orderBy(desc(s.auditLog.createdAt)).limit(51).offset((page - 1) * 50);
  return <><Head title={t("Activity log")} /><section className="card flush"><Table head={[t("When"), t("Who"), t("What"), t("Details")]} rows={rows.slice(0, 50).map((r) => [fmtMoment(r.createdAt, ctx.tz, ctx.lang), r.userName, r.action, r.detail])} /></section><div className="row">{page > 1 && <Link className="btn slim" href={`?page=${page - 1}`}>{t("Previous")}</Link>}{rows.length > 50 && <Link className="btn slim" href={`?page=${page + 1}`}>{t("Next")}</Link>}</div></>;
}
