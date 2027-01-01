import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions/auth";
import { ActionForm, LangSelect, Submit } from "@/components/client";
import { Cap, Input } from "@/components/ui";
import { SOCIAL_NOTE, SocialButtons } from "@/components/social";
import { getLang, getPlatform, getSession, safeBack } from "@/lib/core";
import { SOCIAL, pendingPerson } from "@/lib/social";
import { LANGS, translator } from "@/lib/i18n";
import { pageFor, publicName } from "@/lib/seo";

export const generateMetadata = async () => pageFor("/login", "Sign in", `Sign in to ${publicName((await getPlatform()).name)}: administrators, teachers, parents and students, with an email, a phone number or a student login.`);
export default async function Login({ searchParams }: { searchParams: Promise<{ social?: string; back?: string }> }) {
  const session = await getSession(); const { back: asked } = await searchParams;
  if (session) { const area = session.user.schoolId ? "/app" : "/platform"; redirect(safeBack(asked, area) ?? area); }
  const back = safeBack(asked, "/app") ?? safeBack(asked, "/platform");
  const [platform, lang] = [await getPlatform(), await getLang()]; const t = translator(lang);
  const { social = "" } = await searchParams; const person = social === "connect" ? await pendingPerson() : null; const note = Object.hasOwn(SOCIAL_NOTE, social) ? SOCIAL_NOTE[social] : null;
  return <main className="gate"><div className="card stack">
    <div className="row between"><Link href="/" className="logo"><Cap size={34} />{publicName(platform.name)}</Link><div><LangSelect value={lang} options={LANGS} label={t("Language")} /></div></div>
    <h1>{t("Sign in")}</h1>
    {note && <p className="note warn">{t(note)}</p>}
    {person ? <p className="note">{t("There is already a login with this email. Type its password once, and from then on you can sign in with")} {SOCIAL[person.provider]}.</p> : <SocialButtons t={t} or />}
    <ActionForm action={login}>{person && <input type="hidden" name="connect" value="1" />}{back && <input type="hidden" name="back" value={back} />}
      <Input label={t("Email, phone or student login")} name="login" required autoComplete="username" autoCapitalize="none" defaultValue={person?.email ?? ""} />
      <Input label={t("Password")} name="password" type="password" required autoComplete="current-password" />
      <Submit className="btn primary big">{t("Sign in")}</Submit>
    </ActionForm>
    <p className="small muted">{t("Forgot your password? Ask your school's administrator for a new one.")}{platform.supportEmail && <> {t("Administrators can write to")} <a href={`mailto:${platform.supportEmail}`}>{platform.supportEmail}</a>.</>}</p>
    <p className="small">{t("New school?")} <Link href="/signup">{t("Start a free trial")}</Link></p>
  </div></main>;
}
