import Link from "next/link";
import { and, eq, lte, sql } from "drizzle-orm";
import { s } from "@/db";
import { MonthGrid, gridFor } from "@/components/calendar";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
export const metadata = { title: "Calendar" };
export default async function Calendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireSchool(guard("calendar")); const { t } = ctx; const m = (await searchParams).month; const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? m! : ctx.today.slice(0, 7); const g = gridFor(month);
  const events = await ctx.db.select().from(s.events).where(and(eq(s.events.schoolId, ctx.sid), lte(s.events.startsOn, g.at(-1)!), sql`coalesce(${s.events.endsOn}, ${s.events.startsOn}) >= ${g[0]}`)).orderBy(s.events.startsOn);
  return <><Head title={t("Calendar")}>{["admin", "receptionist"].includes(ctx.role) && <Link className="btn primary" href="/app/events/new">{t("Add")}: {t("Event")}</Link>}</Head><section className="card flush"><MonthGrid month={month} today={ctx.today} events={events} t={t} lang={ctx.lang} base="/app/calendar" /></section></>;
}
