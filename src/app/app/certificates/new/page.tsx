import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { CERT_WORDING } from "@/lib/papers";
import { RESOURCES } from "@/lib/resources";
import { Studio } from "../studio";
export const metadata = { title: "New certificate" };
export default async function New() {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.write }); const { t } = ctx; const x = CERT_WORDING[0];
  return <><Head title={t("New certificate")} back="/app/certificates" backLabel={t("Certificates")} /><Studio ctx={ctx} row={{ name: t(x.name), heading: t(x.heading), body: t(x.body), signatory: t("Head of school"), signatory2: "", template: x.template, color: ctx.school.reportStyle.color ?? "green" }} /></>;
}
