import { changePassword } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/client";
import { Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { ROLE_LABEL } from "@/lib/access";
export default async function Account() {
  const ctx = await requireSchool({ evenIfClosed: true }); const { t, user } = ctx;
  return <><Head title={t("My account")} />
    {user.mustChangePassword && <p className="note warn">{t("Choose your own password before you continue.")}</p>}
    <div className="grid-2"><section className="card"><h2>{t("Change password")}</h2><ActionForm action={changePassword} resetOnOk>
      <Input label={t("Current password")} name="current" type="password" required autoComplete="current-password" /><Input label={t("New password")} name="next" type="password" required minLength={8} autoComplete="new-password" hint={t("At least 8 characters")} /><Input label={t("New password again")} name="again" type="password" required autoComplete="new-password" />
      <div><Submit>{t("Change password")}</Submit></div></ActionForm></section>
      <section className="card"><h2>{t("Your details")}</h2><dl className="facts"><div><dt>{t("Name")}</dt><dd>{user.name}</dd></div><div><dt>{t("Login")}</dt><dd>{user.login}</dd></div><div><dt>{t("Role")}</dt><dd>{t(ROLE_LABEL[ctx.role])}</dd></div></dl></section></div></>;
}
