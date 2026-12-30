import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { s } from "@/db";
import { Certificate } from "@/components/certificate";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { RESOURCES } from "@/lib/resources";
import { certWords, mayPrint, ownedDesigns, paperSchool, sampleVars } from "@/lib/report";
import { PREMIUM, certOptions, isPremium } from "@/lib/papers";
export const metadata = { title: "Certificates" };
export default async function Certificates() {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.read }); const { t } = ctx; const rows = await ctx.db.select().from(s.certificates).where(eq(s.certificates.schoolId, ctx.sid)).orderBy(asc(s.certificates.name)); const admin = ctx.role === "admin";
  const school = paperSchool(ctx), w = certWords(ctx), vars = sampleVars(ctx); const owned = await ownedDesigns(ctx); const left = Object.keys(PREMIUM).filter((k) => !owned.has(k));
  return <><Head title={t("Certificates")}><Link className="btn" href="/app/graduation">{t("Graduation")}</Link>{admin && <Link className="btn primary" href="/app/certificates/new">{t("New certificate")}</Link>}</Head><p className="muted">{t("Choose a design and the wording once, then print it for one student or a whole class.")}</p>
    <div className="papers">{rows.map((c) => <section key={c.id} className="card stack-s"><Link href={`/app/certificates/${c.id}`} className="thumb" aria-label={c.name}><Certificate template={c.template} color={c.color} school={school} heading={c.heading} body={c.body} signs={[c.signatory ?? t("Head of school"), c.signatory2]} vars={vars} w={w} options={certOptions(c.options)} sample={mayPrint(c.template, owned) ? null : t("SAMPLE")} /></Link><h2>{c.name}</h2>{isPremium(c.template) && <span className={`badge ${owned.has(c.template) ? "good" : "warn"}`}>{t(owned.has(c.template) ? "Premium" : "Not bought yet")}</span>}<div className="row"><Link className="btn slim primary" href={`/app/certificates/${c.id}/print`}>{t("Print")}</Link>{admin && <Link className="btn slim" href={`/app/certificates/${c.id}/edit`}>{t("Change the design")}</Link>}</div></section>)}
      {admin && left.length > 0 && <Link href="/app/certificates/new?design=prestige#buy" className="card add-paper shop"><b>{t("Premium designs")}</b><span className="muted small">{left.length} {t("beautiful designs to try, from gold and marble to African cloth.")}</span></Link>}{admin && <Link href="/app/certificates/new" className="card add-paper"><Plus size={30} aria-hidden /><b>{t("New certificate")}</b></Link>}</div></>;
}
