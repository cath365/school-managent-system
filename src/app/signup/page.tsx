import Link from "next/link";
import { signup } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/client";
import { Cap, Input, Select } from "@/components/ui";
import { TzInput } from "@/components/tz";
import { getLang, getPlatform } from "@/lib/core";
import { CURRENCIES } from "@/lib/currencies";
import { translator } from "@/lib/i18n";

export const metadata = { title: "Start a free trial" };
export default async function Signup() {
  const [platform, lang] = [await getPlatform(), await getLang()]; const t = translator(lang);
  return <main className="gate wide"><div className="card stack">
    <Link href="/" className="logo"><Cap size={34} />{platform.name}</Link>
    <div className="stack-s"><h1>{t("Start your free trial")}</h1><p className="muted">{t("You get every feature for")} {platform.trialDays} {t("days. No payment is needed to start.")}</p></div>
    {platform.signupsOpen ? <ActionForm action={signup}>
      <div className="fields">
        <Input label={t("School name")} name="school_name" required wide autoComplete="organization" />
        <Input label={t("Your name")} name="name" required autoComplete="name" /><Input label={t("Phone")} name="phone" type="tel" required autoComplete="tel" />
        <Input label={t("Email")} name="email" type="email" required autoComplete="email" hint={t("You will sign in with this")} /><Input label={t("Password")} name="password" type="password" required minLength={8} autoComplete="new-password" hint={t("At least 8 characters")} />
        <Input label={t("Country")} name="country" autoComplete="country-name" /><Select label={t("Currency for school fees")} name="currency" options={CURRENCIES} defaultValue="" blank={t("Choose")} required />
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden style={{ display: "none" }} /><TzInput />
      <p className="small muted">By creating a school you accept the <Link href="/terms" target="_blank">terms of service</Link> and the <Link href="/privacy" target="_blank">privacy policy</Link>.</p>
      <Submit className="btn primary big">{t("Create my school")}</Submit>
    </ActionForm> : <p className="note warn">{t("New schools can't sign up right now. Please contact us.")}</p>}
    <p className="small">{t("Already have an account?")} <Link href="/login">{t("Sign in")}</Link></p>
  </div></main>;
}
