import { and, asc, count, eq, ilike, or } from "drizzle-orm";
import Link from "next/link";
import { s } from "@/db";
import { toggleLogin } from "@/app/actions/records";
import { ActionForm, AutoForm, Submit } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { like } from "@/lib/engine";
import { ROLES, ROLE_LABEL } from "@/lib/access";
import { fmtMoment } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Logins" };
export default async function Users({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("users")); const { t } = ctx; const q = await searchParams; const page = Math.max(1, Math.trunc(Number(q.page)) || 1); const u = s.users; const where = and(eq(u.schoolId, ctx.sid), q.role ? eq(u.role, q.role) : undefined, q.q ? or(ilike(u.name, like(q.q)), ilike(u.login, like(q.q))) : undefined);
  const [rows, [{ n }]] = await Promise.all([ctx.db.select().from(u).where(where).orderBy(asc(u.name)).limit(50).offset((page - 1) * 50), ctx.db.select({ n: count() }).from(u).where(where)]); const url = (p: number) => `?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as Record<string, string>), page: String(p) })}`;
  return <><Head title={t("Logins")} /><p className="muted">{t("Create a login from the person's own page: open the teacher, parent or student and choose “Create login”.")}</p><AutoForm><div className="grow"><label htmlFor="q">{t("Search")}</label><input id="q" type="search" name="q" defaultValue={q.q} /></div><div><label htmlFor="role">{t("Role")}</label><select id="role" name="role" defaultValue={q.role}><option value="">{t("All")}</option>{ROLES.map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}</select></div><button className="btn">{t("Search")}</button></AutoForm>
    <section className="card flush"><Table head={[t("Name"), t("Login"), t("Role"), t("Last sign-in"), t("Status"), ""]} rows={rows.map((x) => [<b key="n">{x.name}</b>, x.login, t(ROLE_LABEL[x.role]), x.lastLoginAt ? fmtMoment(x.lastLoginAt, ctx.tz, ctx.lang) : t("Never"), <Badge key="s" value={x.active ? "active" : "left"}>{t(x.active ? "Active" : "Switched off")}</Badge>, x.id !== ctx.user.id ? <ActionForm key="f" action={toggleLogin} className=""><input type="hidden" name="id" value={x.id} /><Submit className="btn slim">{t(x.active ? "Switch off" : "Switch on")}</Submit></ActionForm> : null])} /></section>
    {n > 50 && <div className="row">{page > 1 && <Link className="btn slim" href={url(page - 1)}>{t("Previous")}</Link>}{t("Page")} {page} / {Math.ceil(n / 50)}{page * 50 < n && <Link className="btn slim" href={url(page + 1)}>{t("Next")}</Link>}</div>}</>;
}
