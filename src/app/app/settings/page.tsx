import { saveSettings } from "@/app/actions/school";
import { ActionForm, Submit } from "@/components/client";
import { Area, Field, Head, Input, Select } from "@/components/ui";
import { and, count, eq, isNotNull } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool } from "@/lib/core";
import { mailSettings } from "@/lib/mail";
import { CURRENCIES } from "@/lib/currencies";
import { LANGS } from "@/lib/i18n";
import { guard } from "@/lib/nav";
export const metadata = { title: "School settings" };
export default async function Settings() {
  const ctx = await requireSchool(guard("settings")); const { t, school: x } = ctx; const zones = Intl.supportedValuesOf("timeZone"); const all = zones.includes(x.timezone) ? zones : [x.timezone, ...zones];
  const [mail, [{ n: everyParent }], [{ n: reach }]] = await Promise.all([mailSettings(ctx.db), ctx.db.select({ n: count() }).from(s.parents).where(eq(s.parents.schoolId, ctx.sid)), ctx.db.select({ n: count() }).from(s.parents).where(and(eq(s.parents.schoolId, ctx.sid), isNotNull(s.parents.email)))]);
  return <><Head title={t("School settings")}><a className="btn" href="/app/backup">{t("Download my data")}</a><a className="btn" href={`/s/${x.slug}`} target="_blank" rel="noreferrer">{t("See the public page")}</a></Head>
    <section className="card"><ActionForm action={saveSettings}><div className="fields"><Input label={t("School name")} name="name" defaultValue={x.name} required /><Input label={t("Motto")} name="motto" defaultValue={x.motto ?? ""} /><Field label={t("Logo")} hint={t("PNG or JPG, up to 4 MB")} id="logo"><input type="file" id="logo" name="logo" accept="image/png,image/jpeg,image/webp" /></Field><Input label={t("Email")} name="email" type="email" defaultValue={x.email} required /><Input label={t("Phone")} name="phone" type="tel" defaultValue={x.phone ?? ""} /><Input label={t("Website")} name="website" type="url" defaultValue={x.website ?? ""} placeholder="https://" /><Input label={t("Address")} name="address" defaultValue={x.address ?? ""} /><Input label={t("City")} name="city" defaultValue={x.city ?? ""} /><Input label={t("Country")} name="country" defaultValue={x.country ?? ""} />
      <Select label={t("Currency for school fees")} name="currency" options={CURRENCIES} defaultValue={x.currency} /><Select label={t("Language")} name="lang" options={LANGS} defaultValue={x.lang} /><Select label={t("Time zone")} name="timezone" options={all.map((z) => ({ id: z, label: z.replace(/_/g, " ") }))} defaultValue={x.timezone} /><Area label={t("About the school")} name="about" defaultValue={x.about ?? ""} hint={t("Shown on your public page")} /></div>
      <label className="check"><input type="checkbox" name="admissionsOpen" defaultChecked={x.admissionsOpen} /> {t("Accept admission applications on the public page")}</label>
      <label className="check"><input type="checkbox" name="emailParents" defaultChecked={x.emailParents} /> {t("Email parents about their children")} <span className="muted small">{mail?.enabled ? `${t("Parents with an email address")}: ${reach} / ${everyParent}` : t("Emails are not set up for this system yet.")}</span></label><div><Submit>{t("Save settings")}</Submit></div></ActionForm></section></>;
}
