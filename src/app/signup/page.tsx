import Link from "next/link";
import { signup } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/client";
import { Cap, Input, Select } from "@/components/ui";
import { TzInput } from "@/components/tz";
import { SocialButtons } from "@/components/social";
import { getLang, getPlatform } from "@/lib/core";
import { SOCIAL, pendingPerson } from "@/lib/social";
import { CURRENCIES } from "@/lib/currencies";
import { translator } from "@/lib/i18n";
import { pageFor, publicName } from "@/lib/seo";

export const generateMetadata = async () => pageFor("/signup", "Start a free trial", `Create your school on ${publicName((await getPlatform()).name)} in a few minutes. Every feature is free during the trial, and no payment is needed to start.`);
export default async function Signup({ searchParams }: { searchParams: Promise<{ social?: string }> }) {
  const [platform, lang] = [await getPlatform(), await getLang()]; const t = translator(lang);
  const person = (await searchParams).social === "new" ? await pendingPerson() : null; const fixed = !!person?.email && person.verified;
  return <main className="gate wide"><div className="card stack">
    <Link href="/" className="logo"><Cap size={34} />{publicName(platform.name)}</Link>
    <div className="stack-s"><h1>{t("Start your free trial")}</h1><p className="muted">{t("You get every feature for")} {platform.trialDays} {t("days. No payment is needed to start.")}</p></div>
    {person && <div className="note stack-s"><p>{t("You are signed in to")} <b>{SOCIAL[person.provider]}</b>{person.email ? ` (${person.email})` : ""}. {t("Fill in the rest to create your school.")}</p><p className="small">{t("Did your school already give you a login? Sign in with it first, then connect this account under My account.")} <Link href="/login">{t("Sign in")}</Link></p></div>}
    {platform.signupsOpen && !person && <SocialButtons t={t} or />}
    {platform.signupsOpen ? <ActionForm action={signup}>{person && <input type="hidden" name="social" value="1" />}
      <div className="fields">
        <Input label={t("School name")} name="school_name" required wide autoComplete="organization" />
        <Input label={t("Your name")} name="name" required autoComplete="name" defaultValue={person?.name ?? ""} /><Input label={t("Phone")} name="phone" type="tel" required autoComplete="tel" />
        <Input label={t("Email")} name="email" type="email" required autoComplete="email" hint={fixed ? undefined : t("You will sign in with this")} defaultValue={person?.email ?? ""} readOnly={fixed} />{!person && <Input label={t("Password")} name="password" type="password" required minLength={8} autoComplete="new-password" hint={t("At least 8 characters")} />}
        <Input label={t("Country")} name="country" autoComplete="country-name" /><Select label={t("Currency for school fees")} name="currency" options={CURRENCIES} defaultValue="" blank={t("Choose")} required />
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden style={{ display: "none" }} /><TzInput />
      <p className="small muted">By creating a school you accept the <Link href="/terms" target="_blank">terms of service</Link> and the <Link href="/privacy" target="_blank">privacy policy</Link>.</p>
      <Submit className="btn primary big">{t("Create my school")}</Submit>
    </ActionForm> : <p className="note warn">{t("New schools can't sign up right now. Please contact us.")}</p>}
    <p className="small">{t("Already have an account?")} <Link href="/login">{t("Sign in")}</Link></p>
  </div></main>;
}
