import { notFound } from "next/navigation";
import { Head } from "@/components/ui";
import { RecordForm } from "@/components/record-form";
import { openResource } from "@/lib/engine";
type P = { params: Promise<{ resource: string }>; searchParams: Promise<Record<string, string | undefined>> };
export default async function New({ params, searchParams }: P) {
  const o = await openResource((await params).resource, "add"); if (!o || o.res.key === "alumni") notFound();
  const { res, ctx } = o; const q = await searchParams;
  const preset = Object.fromEntries(res.fields.filter((f) => q[f.name]).map((f) => [f.name, q[f.name]]));
  return <><Head title={`${ctx.t("Add")}: ${ctx.t(res.one)}`} back={`/app/${res.key}`} backLabel={ctx.t(res.many)} />{q.added && <p className="note good" role="status">{ctx.t("Saved. You can add the next one.")}</p>}<RecordForm key={q.added ? Date.now() : 0} ctx={ctx} res={res} row={Object.keys(preset).length ? preset : null} /></>;
}
