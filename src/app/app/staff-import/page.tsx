import { importStaff } from "@/app/actions/imports";
import { ActionForm, Submit } from "@/components/client";
import { Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { SHEET_TYPES } from "@/lib/sheet-types";
export const metadata = { title: "Import staff" };
export default async function Import() {
  const { t } = await requireSchool(guard("staff-import"));
  return <><Head title={t("Import staff")} back="/app/teachers" backLabel={t("Teachers")} /><section className="card stack"><ol style={{ margin: 0, paddingLeft: "1.2rem" }} className="stack-s"><li>{t("Download the template and open it in Excel or Google Sheets.")} <a href="/app/staff-import/template">{t("Download template")}</a></li><li>{t("Add one person per row. The role can be teacher, accountant, librarian, receptionist, hostel manager, driver or support staff. Leave it empty for a teacher.")}</li><li>{t("Save it as an Excel file or CSV, then choose it here.")}</li></ol><ActionForm action={importStaff} resetOnOk><Field label={t("Excel or CSV file")} required id="file" hint={t("Someone whose phone number or email is already on the staff list is left as they are. If any row has a problem, nothing is imported and you are told which row to fix.")}><input id="file" type="file" name="file" accept={SHEET_TYPES} required /></Field><label className="check"><input type="checkbox" name="addPlaces" /> {t("Add the departments and positions that are missing")} <span className="muted small">{t("Check the names first. “Teaching” and “Teachers” would become two departments.")}</span></label><div><Submit>{t("Import staff")}</Submit></div></ActionForm></section></>;
}
