import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, MessageSquareText, Plus } from "lucide-react";
import { AutoForm } from "@/components/client";
import { Empty, Head } from "@/components/ui";
import { FieldValue } from "@/components/fields";
import { canWrite, formOptions, listRows, openResource, selfOnly, visibleFields } from "@/lib/engine";
import { REFS } from "@/lib/resources";
import { mayFollowUp } from "@/lib/prospects";
import { PAGES } from "@/lib/nav";
import { s } from "@/db";

type P = { params: Promise<{ resource: string }>; searchParams: Promise<Record<string, string | undefined>> };
export async function generateMetadata({ params }: P) { const o = await openResource((await params).resource); return { title: o ? o.ctx.t(o.res.many) : "Not found" }; }

export default async function List({ params, searchParams }: P) {
  const o = await openResource((await params).resource); if (!o) notFound();
  const { res, ctx } = o; const { t } = ctx; const q = await searchParams;
  const fields = visibleFields(ctx, res); const self = selfOnly(ctx, res);
  const people = res.table === (s.students as any) || res.table === (s.staff as any); const isStudents = res.key === "students"; const isStaff = people && !isStudents && res.key !== "alumni";
  const filters = fields.filter((f) => f.filter && !(self && f.managerOnly) && !(f.type === "ref" && REFS[f.ref!].big));
  const [{ rows, total, page, pages, labels }, options] = await Promise.all([listRows(ctx, res, q), formOptions(ctx, filters, true)]);
  const cols = fields.filter((f) => f.list && f.type !== "image"); const writable = canWrite(ctx, res) || self; const links = rows.map((r) => res.links?.(r, ctx.role) ?? []);
  const url = (p: Record<string, string>) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(q).filter(([, v]) => v) as [string, string][]), ...p })}`;
  const filtered = Object.entries(q).some(([k, v]) => v && k !== "page"); const named = isStudents || isStaff || res.key === "alumni" || res.key === "applications";
  return <>
    <Head title={t(res.many)}>
      {ctx.isStaff && total > 0 && <a className="btn" href={`/app/${res.key}/export${url({})}`}><Download size={17} /> {t("Export")}</a>}
      {isStudents && writable && <Link className="btn" href="/app/student-import">{t("Import")}</Link>}
      {res.key === "parents" && PAGES["parent-import"].roles.includes(ctx.role) && <Link className="btn" href="/app/parent-import">{t("Import")}</Link>}
      {isStaff && PAGES["staff-import"].roles.includes(ctx.role) && <Link className="btn" href="/app/staff-import">{t("Import")}</Link>}
      {(res.key === "enquiries" || res.key === "applications") && mayFollowUp(ctx) && !ctx.supportBy && <Link className="btn" href={`/app/sms?to=p:${res.key === "enquiries" ? "enquired-new" : "applied"}`}><MessageSquareText size={17} /> {t("Text them")}</Link>}
      {(res.key === "hostel-allocations" || res.key === "transport-allocations") && ctx.has("finance") && PAGES["invoices/new"].roles.includes(ctx.role) && <Link className="btn" href="/app/invoices/new#extras">{t("Bill fees")}</Link>}
      {res.key === "transport-allocations" && PAGES.bus.roles.includes(ctx.role) && ctx.isStaff && <Link className="btn" href="/app/bus">{t("Where is the bus")}</Link>}
      {writable && res.key !== "alumni" && <Link className="btn primary" href={`/app/${res.key}/new`}><Plus size={17} /> {t("Add")}: {t(res.one)}</Link>}
    </Head>
    {res.intro && <p className="muted">{t(res.intro)}</p>}
    {(total > 10 || filtered || filters.length > 0) && <AutoForm>
      {(res.search.length > 0 || fields.some((f) => f.type === "ref" && f.list)) && <div className="grow"><label htmlFor="q">{t("Search")}</label><input id="q" type="search" name="q" defaultValue={q.q} /></div>}
      {filters.map((f) => { const st = f.name === "status" && people; return <div key={f.name}><label htmlFor={`x-${f.name}`}>{t(f.label)}</label><select id={`x-${f.name}`} name={f.name} defaultValue={q[f.name] ?? (st ? "active" : "")}><option value={st ? "all" : ""}>{t("All")}</option>{f.type === "ref" ? options[f.ref!].map((x) => <option key={x.id} value={x.id}>{x.label}</option>) : Object.entries(f.options!).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>; })}
      <button className="btn">{t("Search")}</button>
    </AutoForm>}
    <section className="card flush">
      {rows.length ? <div className="scroll"><table><thead><tr>{named && <th>{t("Name")}</th>}{cols.map((f) => <th key={f.name} className={f.type === "money" || f.type === "int" ? "num" : undefined}>{t(f.label)}</th>)}<th><span className="sr">{t("Open")}</span></th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id}>{named && <td><Link href={`/app/${res.key}/${r.id}`}><b>{res.title(r)}</b></Link></td>}
          {cols.map((f, k) => <td key={f.name} className={f.type === "money" || f.type === "int" ? "num" : undefined}>{!named && k === 0 && r[f.name] ? <Link href={`/app/${res.key}/${r.id}`}><b><FieldValue f={f} row={r} labels={labels} t={t} lang={ctx.lang} currency={ctx.school.currency} compact /></b></Link> : <FieldValue f={f} row={r} labels={labels} t={t} lang={ctx.lang} currency={ctx.school.currency} compact />}</td>)}
          <td className="tight"><div className="row" style={{ flexWrap: "nowrap" }}>{links[i].map((l) => <Link key={l.href} className="btn slim" href={l.href}>{t(l.label)}</Link>)}<Link className="btn slim" href={`/app/${res.key}/${r.id}`}>{t("Open")}</Link></div></td></tr>)}</tbody></table></div>
        : <Empty><p>{filtered ? t("Nothing matches this search.") : `${t("Nothing here yet.")}`}</p>{!filtered && writable && res.key !== "alumni" && <Link className="btn primary" href={`/app/${res.key}/new`}><Plus size={17} /> {t("Add")}: {t(res.one)}</Link>}</Empty>}
    </section>
    {total > 0 && <div className="row between small"><span className="muted">{total} {t("in total")}</span>{pages > 1 && <span className="row">{page > 1 && <Link className="btn slim" href={url({ page: String(page - 1) })}>{t("Previous")}</Link>}{t("Page")} {page} / {pages}{page < pages && <Link className="btn slim" href={url({ page: String(page + 1) })}>{t("Next")}</Link>}</span>}</div>}
  </>;
}
