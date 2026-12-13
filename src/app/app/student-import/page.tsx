import { importStudents } from "@/app/actions/school";
import { ActionForm, Submit } from "@/components/client";
import { Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
export const metadata = { title: "Import students" };
export default async function Import() {
  const { t } = await requireSchool(guard("student-import"));
  return <><Head title={t("Import students")} back="/app/students" backLabel={t("Students")} /><section className="card stack"><ol style={{ margin: 0, paddingLeft: "1.2rem" }} className="stack-s"><li>{t("Download the template and open it in Excel or Google Sheets.")} <a href="/app/student-import/template">{t("Download template")}</a></li><li>{t("Add one student per row. Class names must match the classes in the system.")}</li><li>{t("Save it as CSV, then choose it here.")}</li></ol><ActionForm action={importStudents} resetOnOk><Field label={t("CSV file")} required id="file" hint={t("If any row has a problem, nothing is imported and you are told which row to fix.")}><input id="file" type="file" name="file" accept=".csv,text/csv" required /></Field><div><Submit>{t("Import students")}</Submit></div></ActionForm></section></>;
}
