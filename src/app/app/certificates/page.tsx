import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { s } from "@/db";
import { Certificate } from "@/components/certificate";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { RESOURCES } from "@/lib/resources";
import { certWords, paperSchool, sampleVars } from "@/lib/report";
export const metadata = { title: "Certificates" };
export default async function Certificates() {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.read }); const { t } = ctx; const rows = await ctx.db.select().from(s.certificates).where(eq(s.certificates.schoolId, ctx.sid)).orderBy(asc(s.certificates.name)); const admin = ctx.role === "admin";
  const school = paperSchool(ctx), w = certWords(ctx), vars = sampleVars(ctx);
  return <><Head title={t("Certificates")}>{admin && <Link className="btn primary" href="/app/certificates/new">{t("New certificate")}</Link>}</Head><p className="muted">{t("Choose a design and the wording once, then print it for one student or a whole class.")}</p>
    <div className="papers">{rows.map((c) => <section key={c.id} className="card stack-s"><Link href={`/app/certificates/${c.id}`} className="thumb" aria-label={c.name}><Certificate template={c.template} color={c.color} school={school} heading={c.heading} body={c.body} signs={[c.signatory ?? t("Head of school"), c.signatory2]} vars={vars} w={w} /></Link><h2>{c.name}</h2><div className="row"><Link className="btn slim primary" href={`/app/certificates/${c.id}/print`}>{t("Print")}</Link>{admin && <Link className="btn slim" href={`/app/certificates/${c.id}/edit`}>{t("Change the design")}</Link>}</div></section>)}
      {admin && <Link href="/app/certificates/new" className="card add-paper"><Plus size={30} aria-hidden /><b>{t("New certificate")}</b></Link>}</div></>;
}
