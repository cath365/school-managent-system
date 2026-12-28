import { eq } from "drizzle-orm";
import { s } from "@/db";
import { changePassword, disconnectSocial } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/client";
import { SOCIAL_NOTE, SocialButtons } from "@/components/social";
import { Head, Input } from "@/components/ui";
import { requireSchool, safeBack } from "@/lib/core";
import { ROLE_LABEL } from "@/lib/access";
import { NO_PASSWORD, SOCIAL, socialOn, type Social } from "@/lib/social";
export default async function Account({ searchParams }: { searchParams: Promise<{ social?: string; back?: string }> }) {
  const ctx = await requireSchool({ evenIfClosed: true }); const { t, user } = ctx; const { social = "", back: asked } = await searchParams; const back = user.mustChangePassword ? safeBack(asked, "/app") : null; const note = Object.hasOwn(SOCIAL_NOTE, social) ? SOCIAL_NOTE[social] : null;
  const linked = await ctx.db.select().from(s.userIdentities).where(eq(s.userIdentities.userId, user.id)); const fresh = user.passwordHash === NO_PASSWORD;
  return <><Head title={t("My account")} />
    {user.mustChangePassword && <p className="note warn">{t("Choose your own password before you continue.")}</p>}
    {note && <p className={`note ${social === "connected" ? "good" : "warn"}`}>{t(note)}</p>}
    <div className="grid-2"><section className="card"><h2>{t(fresh ? "Choose a password" : "Change password")}</h2>{fresh && <p className="muted small">{t("You sign in with Google or Facebook. A password lets you in if that stops working.")}</p>}<ActionForm action={changePassword} resetOnOk>{back && <input type="hidden" name="back" value={back} />}
      {!fresh && <Input label={t("Current password")} name="current" type="password" required autoComplete="current-password" />}<Input label={t("New password")} name="next" type="password" required minLength={8} autoComplete="new-password" hint={t("At least 8 characters")} /><Input label={t("New password again")} name="again" type="password" required autoComplete="new-password" />
      <div><Submit>{t(fresh ? "Save password" : "Change password")}</Submit></div></ActionForm></section>
      <section className="card"><h2>{t("Your details")}</h2><dl className="facts"><div><dt>{t("Name")}</dt><dd>{user.name}</dd></div><div><dt>{t("Login")}</dt><dd>{user.login}</dd></div><div><dt>{t("Role")}</dt><dd>{t(ROLE_LABEL[ctx.role])}</dd></div></dl></section>
      {(socialOn().length > 0 || linked.length > 0) && !ctx.supportBy && <section className="card stack"><h2>{t("Sign in with Google or Facebook")}</h2>
        {linked.map((x) => <div key={x.id} className="row between"><span><b>{SOCIAL[x.provider as Social]}</b>{x.email && <span className="muted small"> {x.email}</span>}</span>{!fresh && <ActionForm action={disconnectSocial} className="row"><input type="hidden" name="provider" value={x.provider} /><Submit className="btn slim">{t("Disconnect")}</Submit></ActionForm>}</div>)}
        <SocialButtons t={t} connect skip={linked.map((x) => x.provider)} /></section>}</div></>;
}
