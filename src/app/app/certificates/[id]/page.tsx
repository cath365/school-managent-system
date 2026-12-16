import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteRecordAction } from "@/app/actions/records";
import { Certificate } from "@/components/certificate";
import { ActionForm, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { certWords, mayPrint, ownedDesigns, paperSchool, sampleVars, schoolStamp } from "@/lib/report";
import { StampAt } from "@/components/date-stamp";
import { certPaper, stampDay } from "@/lib/stamp";
import { certOptions } from "@/lib/papers";
export const metadata = { title: "Certificate" };
export default async function View({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.read }); const { t } = ctx; const c = await getRow(ctx, RESOURCES.certificates, (await params).id); if (!c) notFound(); const admin = ctx.role === "admin";
  return <><Head title={c.name} back="/app/certificates" backLabel={t("Certificates")}>{admin && <Link className="btn" href={`/app/certificates/${c.id}/edit`}>{t("Change the design")}</Link>}<Link className="btn primary" href={`/app/certificates/${c.id}/print`}>{t("Print for students")}</Link></Head>
    <p className="muted">{t("An example with a made-up student.")}</p><Certificate template={c.template} color={c.color} school={paperSchool(ctx)} heading={c.heading} body={c.body} signs={[c.signatory ?? t("Head of school"), c.signatory2]} vars={sampleVars(ctx)} w={certWords(ctx)} options={certOptions(c.options)} sample={mayPrint(c.template, await ownedDesigns(ctx)) ? null : t("SAMPLE")} dateStamp={(await (async () => { const st = (await schoolStamp(ctx)).use; return st.certificates ? <StampAt s={st} day={stampDay(ctx.today, ctx.lang)} at={st.place[certPaper(c.template)]} /> : null; })())} />
    {admin && <ActionForm action={deleteRecordAction} confirm={`${t("Remove this record?")} ${t("This can't be undone.")}`}><input type="hidden" name="_res" value="certificates" /><input type="hidden" name="_id" value={c.id} /><div><Submit className="btn danger slim">{t("Remove")}</Submit></div></ActionForm>}</>;
}
