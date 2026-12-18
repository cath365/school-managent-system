import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { getLang } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { translator } from "@/lib/i18n";
export const metadata = { title: "Emails", robots: { index: false }, referrer: "no-referrer" };
/** Reached from the link at the bottom of each email. Nothing changes until the button is pressed, because some mail programs open links by themselves. */
export default async function StopEmails({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token; if (!isUuid(token)) notFound(); const db = await getDb();
  const [x] = await db.select({ off: s.parents.emailOff, email: s.parents.email, school: s.schools.name, lang: s.schools.lang }).from(s.parents).innerJoin(s.schools, eq(s.schools.id, s.parents.schoolId)).where(eq(s.parents.emailToken, token)); if (!x) notFound(); const t = translator(await getLang(x.lang));
  return <main className="wrap" style={{ maxWidth: 560, padding: "4rem 1.25rem" }}><section className="card stack"><h1 style={{ fontSize: "1.5rem" }}>{x.school}</h1>
    <p>{x.off ? t("Emails about your child are off for this address:") : t("Emails about your child are on for this address:")} <b>{x.email}</b></p>
    <form action={`/email/stop/${token}/now`} method="post"><input type="hidden" name="want" value={x.off ? "on" : "off"} /><button className={x.off ? "btn primary" : "btn danger"}>{t(x.off ? "Turn the emails on again" : "Stop these emails")}</button></form></section></main>;
}
