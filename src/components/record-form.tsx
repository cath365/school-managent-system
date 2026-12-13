import Link from "next/link";
import { saveRecordAction } from "@/app/actions/records";
import { ActionForm, PlaceFields, Submit } from "./client";
import { FieldInput } from "./fields";
import type { Ctx } from "@/lib/core";
import { REFS, type Resource } from "@/lib/resources";
import { formFields, formOptions, labelsFor } from "@/lib/engine";

export const placeWords = (t: Ctx["t"]) => ({ department: t("Department"), position: t("Position"), choose: t("Choose"), first: t("Choose a department first"), hint: t("Their job title") });
export async function RecordForm({ ctx, res, row }: { ctx: Ctx; res: Resource; row: any }) {
  const fields = formFields(ctx, res); const { t } = ctx; const isStaff = fields.some((f) => f.name === "positionId");
  const [options, labels] = await Promise.all([formOptions(ctx, fields), labelsFor(ctx, fields, row ? [row] : [])]);
  return <section className="card"><ActionForm action={saveRecordAction}>
    <input type="hidden" name="_res" value={res.key} /><input type="hidden" name="_id" value={row?.id ?? ""} />
    <div className="fields">{fields.map((f) => isStaff && f.name === "positionId" ? null : isStaff && f.name === "departmentId" ? <PlaceFields key={f.name} required departments={options.departments} positions={options.positions} department={row?.departmentId} position={row?.positionId} words={placeWords(t)} /> : <FieldInput key={f.name} follows={f.type === "ref" ? fields.find((x) => x.ref && x.ref === REFS[f.ref!].parent?.ref)?.name : undefined} f={f} row={row} labels={labels} options={options} t={t} today={ctx.today} currency={ctx.school.currency} />)}</div>
    <div className="row"><Submit>{t("Save")}</Submit>{!row?.id && <Submit className="btn" name="_next" value="new">{t("Save and add another")}</Submit>}<Link className="btn" href={row?.id ? `/app/${res.key}/${row.id}` : `/app/${res.key}`}>{t("Cancel")}</Link></div>
  </ActionForm></section>;
}
