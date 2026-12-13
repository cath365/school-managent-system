import { eq, getTableColumns, getTableName, inArray, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { audit, requireSchool } from "@/lib/core";
/** Everything the school has entered, as one JSON file. Works after the subscription ends too. */
export async function GET() {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); const out: Record<string, unknown> = { school: { ...ctx.school, ownerNotes: undefined }, exportedAt: new Date().toISOString() };
  for (const table of Object.values(schema)) {
    if (!is(table, PgTable)) continue; const cols: any = getTableColumns(table as PgTable); if (!cols.schoolId || table === schema.files) continue;
    const { passwordHash: _p, schoolId: _s, ...keep } = cols; out[getTableName(table as PgTable)] = await ctx.db.select(keep).from(table as PgTable).where(eq(cols.schoolId, ctx.sid));
  }
  out.invoice_items = await ctx.db.select().from(schema.invoiceItems).where(inArray(schema.invoiceItems.invoiceId, ctx.db.select({ id: schema.invoices.id }).from(schema.invoices).where(eq(schema.invoices.schoolId, ctx.sid))));
  await audit(ctx, "Downloaded all school data"); return new Response(JSON.stringify(out, null, 1), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${ctx.school.slug}-data.json"`, "Cache-Control": "no-store" } });
}
