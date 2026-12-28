import { importStudents } from "@/app/actions/imports";
import { ActionForm, Submit } from "@/components/client";
import { Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { SHEET_TYPES } from "@/lib/sheet-types";
export const metadata = { title: "Import students" };
export default async function Import() {
  const { t, role } = await requireSchool(guard("student-import"));
  return <><Head title={t("Import students")} back="/app/students" backLabel={t("Students")} /><section className="card stack"><ol style={{ margin: 0, paddingLeft: "1.2rem" }} className="stack-s"><li>{t("Download the template and open it in Excel or Google Sheets.")} <a href="/app/student-import/template">{t("Download template")}</a></li><li>{t("Add one student per row. Class names must match the classes in the system.")}</li><li>{t("Save it as an Excel file or CSV, then choose it here.")}</li></ol><ActionForm action={importStudents} resetOnOk><Field label={t("Excel or CSV file")} required id="file" hint={t("If any row has a problem, nothing is imported and you are told which row to fix.")}><input id="file" type="file" name="file" accept={SHEET_TYPES} required /></Field>{role === "admin" && <label className="check"><input type="checkbox" name="addClasses" /> {t("Add the classes and sections that are missing")} <span className="muted small">{t("Check the class names first. “Grade 1” and “Grade1” would become two classes.")}</span></label>}<div><Submit>{t("Import students")}</Submit></div></ActionForm></section></>;
}
