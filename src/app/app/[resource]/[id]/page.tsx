import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteRecordAction } from "@/app/actions/records";
import { ActionForm, Submit } from "@/components/client";
import { FieldValue } from "@/components/fields";
import { ApplicationPanel, LoginPanel, ParentPanels, StudentPanels, TeachingPanel, WorkersPanel } from "@/components/panels";
import { Head } from "@/components/ui";
import { ExpensePanel } from "@/components/oversight";
import { canRemove, canWrite, getRow, labelsFor, openResource, selfOnly, visibleFields } from "@/lib/engine";

export default async function View({ params }: { params: Promise<{ resource: string; id: string }> }) {
  const p = await params; const o = await openResource(p.resource); if (!o) notFound();
  const { ctx, res } = o; const { t } = ctx; const row = await getRow(ctx, res, p.id); if (!row) notFound();
  const fields = visibleFields(ctx, res); const labels = await labelsFor(ctx, fields, [row]);
  const expense = res.key === "expenses"; const locked = expense && (!!row.reversalOf || ["submitted", "pending", "cancelled"].includes(row.status)); // see lib/approvals.ts
  const editable = (canWrite(ctx, res) || (selfOnly(ctx, res) && row.status === "pending")) && !locked;
  const staffRow = "staffNo" in row; const studentRow = "admissionNo" in row; const photo = fields.find((f) => f.type === "image");
  return <>
    <Head title={t(res.title(row))} back={`/app/${res.key}`} backLabel={t(res.many)}>
      {res.links?.(row, ctx.role).map((l) => <Link key={l.href} className="btn" href={l.href}>{t(l.label)}</Link>)}
      {studentRow && ctx.has("exams") && ["admin", "teacher"].includes(ctx.role) && <Link className="btn" href={`/app/report-cards/${row.id}`}>{t("Report card")}</Link>}
      {studentRow && ["admin", "receptionist"].includes(ctx.role) && <Link className="btn" href={`/app/id-cards?student=${row.id}`}>{t("ID card")}</Link>}
      {editable && <Link className="btn primary" href={`/app/${res.key}/${row.id}/edit`}>{t("Edit")}</Link>}
    </Head>
    <section className="card stack">
      {photo && row[photo.name] && <img className="photo" src={`/files/${row[photo.name]}`} alt="" />}
      <dl className="facts">{fields.filter((f) => f.type !== "image").map((f) => <div key={f.name} className={f.type === "long" ? "wide" : undefined}><dt>{t(f.label)}</dt><dd><FieldValue f={f} row={row} labels={labels} t={t} lang={ctx.lang} currency={ctx.school.currency} /></dd></div>)}</dl>
    </section>
    {studentRow && <StudentPanels ctx={ctx} row={row} />}
    {res.key === "parents" && <ParentPanels ctx={ctx} row={row} />}
    {res.key === "departments" && <WorkersPanel ctx={ctx} by="departmentId" row={row} />}
    {res.key === "positions" && <WorkersPanel ctx={ctx} by="positionId" row={row} />}
    {res.key === "applications" && <ApplicationPanel ctx={ctx} row={row} />}
    {staffRow && <TeachingPanel ctx={ctx} row={row} />}
    {expense && <ExpensePanel ctx={ctx} row={row} />}
    {(staffRow || res.key === "parents" || (studentRow && row.status === "active")) && <LoginPanel ctx={ctx} kind={staffRow ? "staff" : studentRow ? "students" : "parents"} row={row} />}
    {(canRemove(ctx, res) || (selfOnly(ctx, res) && row.status === "pending")) && (!expense || (row.status === "draft" && !row.reversalOf)) && <ActionForm action={deleteRecordAction} confirm={`${t("Remove this record?")} ${t("This can't be undone.")}`}><input type="hidden" name="_res" value={res.key} /><input type="hidden" name="_id" value={row.id} /><div><Submit className="btn danger slim">{t("Remove")}</Submit></div></ActionForm>}
  </>;
}
