import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { addUsualDepartments, placeWorkers } from "@/app/actions/records";
import { ActionForm, AutoForm, PlaceFields, Submit } from "@/components/client";
import { placeWords } from "@/components/record-form";
import { Empty, Head } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/access";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { guard } from "@/lib/nav";
export const metadata = { title: "Place workers" };
export default async function Place({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await requireSchool(guard("staff-placement")); const { t } = ctx; const show = (await searchParams).show === "all" ? "all" : "";
  const [people, departments, positions] = await Promise.all([ctx.db.select().from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active"))).orderBy(asc(s.staff.firstName), asc(s.staff.lastName)), refOptions(ctx, "departments"), refOptions(ctx, "positions")]);
  const rows = show ? people : people.filter((p) => !p.departmentId || !p.positionId); const ready = departments.length > 0 && positions.length > 0;
  return <><Head title={t("Place workers")}><Link className="btn" href="/app/departments">{t("Departments")}</Link><Link className="btn" href="/app/positions">{t("Positions")}</Link><Link className="btn primary" href="/app/staff/new">{t("Add a worker")}</Link></Head>
    <p className="muted">{t("Give every worker a department and a position.")}</p>
    {!ready ? <section className="card stack"><h2>{t("Start with departments and positions")}</h2><p>{t("Add the usual ones for a school, then rename or remove them as you like.")}</p><ActionForm action={addUsualDepartments}><div><Submit>{t("Add the usual departments and positions")}</Submit></div></ActionForm></section> : <>
      <AutoForm><div><label htmlFor="show">{t("Show")}</label><select id="show" name="show" defaultValue={show}><option value="">{t("Not placed yet")}</option><option value="all">{t("All staff")}</option></select></div></AutoForm>
      <section className="card flush"><ActionForm action={placeWorkers} className="">
        {rows.length ? <div className="scroll"><table><thead><tr><th>{t("Name")}</th><th>{t("Role")}</th><th>{t("Department")}</th><th>{t("Position")}</th></tr></thead><tbody>
          {rows.map((p) => <tr key={p.id}><td><Link href={`/app/staff/${p.id}`}><b>{p.firstName} {p.lastName}</b></Link></td><td>{t(ROLE_LABEL[p.role] ?? p.role)}</td><PlaceFields compact={`${p.firstName} ${p.lastName}`} names={[`d_${p.id}`, `p_${p.id}`]} departments={departments} positions={positions} department={p.departmentId} position={p.positionId} words={placeWords(t)} /></tr>)}
        </tbody></table></div> : <Empty><p>{t("Every worker has a department and a position.")}</p></Empty>}
        {rows.length > 0 && <div className="card-head" style={{ border: 0, borderTop: "1px solid var(--line)" }}><Submit>{t("Save")}</Submit></div>}
      </ActionForm></section></>}
  </>;
}
