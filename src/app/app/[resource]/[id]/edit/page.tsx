import { notFound } from "next/navigation";
import { Head } from "@/components/ui";
import { RecordForm } from "@/components/record-form";
import { getRow, openResource } from "@/lib/engine";
export default async function Edit({ params }: { params: Promise<{ resource: string; id: string }> }) {
  const p = await params; const o = await openResource(p.resource, "add"); if (!o) notFound();
  const row = await getRow(o.ctx, o.res, p.id); if (!row) notFound();
  return <><Head title={`${o.ctx.t("Edit")}: ${o.res.title(row)}`} back={`/app/${o.res.key}/${row.id}`} backLabel={o.ctx.t(o.res.one)} /><RecordForm ctx={o.ctx} res={o.res} row={row} /></>;
}
