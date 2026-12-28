import { importParents } from "@/app/actions/imports";
import { ActionForm, Submit } from "@/components/client";
import { Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { SHEET_TYPES } from "@/lib/sheet-types";
export const metadata = { title: "Import parents" };
export default async function Import() {
  const { t } = await requireSchool(guard("parent-import"));
  return <><Head title={t("Import parents")} back="/app/parents" backLabel={t("Parents")} /><section className="card stack"><ol style={{ margin: 0, paddingLeft: "1.2rem" }} className="stack-s"><li>{t("Download the template and open it in Excel or Google Sheets.")} <a href="/app/parent-import/template">{t("Download template")}</a></li><li>{t("Add one parent per row. Under children, write the admission numbers of their children, such as 0001 0002, to link them.")}</li><li>{t("Save it as an Excel file or CSV, then choose it here.")}</li></ol><ActionForm action={importParents} resetOnOk><Field label={t("Excel or CSV file")} required id="file" hint={t("A parent whose phone number or email is already in the system is not added twice. If any row has a problem, nothing is imported and you are told which row to fix.")}><input id="file" type="file" name="file" accept={SHEET_TYPES} required /></Field><div><Submit>{t("Import parents")}</Submit></div></ActionForm></section></>;
}
