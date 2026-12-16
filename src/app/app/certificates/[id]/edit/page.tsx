import { notFound } from "next/navigation";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { Studio } from "../../studio";
import { certOptions } from "@/lib/papers";
export const metadata = { title: "Certificate" };
export default async function Edit({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.write }); const c = await getRow(ctx, RESOURCES.certificates, (await params).id); if (!c) notFound();
  return <><Head title={c.name} back={`/app/certificates/${c.id}`} backLabel={ctx.t("Certificates")} /><Studio ctx={ctx} row={{ id: c.id, name: c.name, heading: c.heading, body: c.body, signatory: c.signatory ?? "", signatory2: c.signatory2 ?? "", template: c.template, color: c.color, options: certOptions(c.options) }} /></>;
}
