import { listRows, openResource, visibleFields } from "@/lib/engine";
import { csv } from "@/lib/csv";
export async function GET(req: Request, { params }: { params: Promise<{ resource: string }> }) {
  const o = await openResource((await params).resource); if (!o || !o.ctx.isStaff) return new Response("Not found", { status: 404 });
  const { res, ctx } = o; const { rows, labels } = await listRows(ctx, res, Object.fromEntries(new URL(req.url).searchParams), true);
  const fields = visibleFields(ctx, res).filter((f) => f.type !== "file" && f.type !== "image");
  return csv(res.key, [fields.map((f) => ctx.t(f.label)), ...rows.map((r) => fields.map((f) => { const v = r[f.name]; return v === null || v === undefined ? "" : f.type === "ref" ? labels[v] ?? "" : f.type === "select" ? ctx.t(f.options![v] ?? v) : f.type === "bool" ? ctx.t(v ? "Yes" : "No") : v; }))]);
}
