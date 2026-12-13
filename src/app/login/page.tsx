import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions/auth";
import { ActionForm, LangSelect, Submit } from "@/components/client";
import { Cap, Input } from "@/components/ui";
import { getLang, getPlatform, getSession } from "@/lib/core";
import { LANGS, translator } from "@/lib/i18n";

export const metadata = { title: "Sign in" };
export default async function Login() {
  const session = await getSession();
  if (session) redirect(session.user.schoolId ? "/app" : "/platform");
  const [platform, lang] = [await getPlatform(), await getLang()]; const t = translator(lang);
  return <main className="gate"><div className="card stack">
    <div className="row between"><Link href="/" className="logo"><Cap size={34} />{platform.name}</Link><div><LangSelect value={lang} options={LANGS} label={t("Language")} /></div></div>
    <h1>{t("Sign in")}</h1>
    <ActionForm action={login}>
      <Input label={t("Email, phone or student login")} name="login" required autoComplete="username" autoCapitalize="none" />
      <Input label={t("Password")} name="password" type="password" required autoComplete="current-password" />
      <Submit className="btn primary big">{t("Sign in")}</Submit>
    </ActionForm>
    <p className="small muted">{t("Forgot your password? Ask your school's administrator for a new one.")}{platform.supportEmail && <> {t("Administrators can write to")} <a href={`mailto:${platform.supportEmail}`}>{platform.supportEmail}</a>.</>}</p>
    <p className="small">{t("New school?")} <Link href="/signup">{t("Start a free trial")}</Link></p>
  </div></main>;
}
