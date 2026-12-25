import Link from "next/link";
import { billClass, billStudent } from "@/app/actions/finance";
import { ActionForm, Picker, Submit } from "@/components/client";
import { Field, Head, Input, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { addDays } from "@/lib/format";
import { guard } from "@/lib/nav";
import { termList } from "@/lib/report";
import { CHARGE_TYPES } from "@/lib/charges";
export const metadata = { title: "Create invoices" };
export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ student?: string }> }) {
  const ctx = await requireSchool(guard("invoices/new")); const { t } = ctx; const sid = (await searchParams).student; const cur = ctx.school.currency;
  const [terms, classes, [st]] = await Promise.all([termList(ctx), refOptions(ctx, "classes"), sid ? refOptions(ctx, "students", { ids: [sid] }) : Promise.resolve([])]);
  const term = terms.find((x) => x.isCurrent) ?? terms[0]; const due = addDays(ctx.today, 30);
  const one = <section className="card" key="one"><h2>{t("Bill one student")}</h2><ActionForm action={billStudent}>
    <div className="fields"><Field label={t("Student")} required wide id="student"><Picker inputId="student" name="student" kind="students" value={st?.id} label={st?.label} required placeholder={t("Type a name to search")} /></Field><Input label={t("Title")} name="title" required /><Input label={t("Due date")} name="due" type="date" defaultValue={due} required /></div>
    <table><thead><tr><th>{t("Description")}</th><th>{t("Type of charge")}</th><th>{t("Amount")} ({cur})</th></tr></thead><tbody>{[0, 1, 2, 3, 4].map((i) => <tr key={i}><td><input name={`l${i}`} aria-label={`${t("Description")} ${i + 1}`} /></td><td style={{ width: 200 }}><select name={`c${i}`} aria-label={`${t("Type of charge")} ${i + 1}`} defaultValue="fees">{Object.entries(CHARGE_TYPES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></td><td style={{ width: 150 }}><input name={`a${i}`} inputMode="decimal" aria-label={`${t("Amount")} ${i + 1}`} /></td></tr>)}</tbody></table>
    <div style={{ maxWidth: 220 }}><Input label={`${t("Discount")} (${cur})`} name="discount" inputMode="decimal" /></div><div><Submit>{t("Create invoice")}</Submit></div></ActionForm></section>;
  const many = <section className="card" key="many"><h2>{t("Bill a whole class")}</h2><ActionForm action={billClass}>
    <p className="muted">{t("Uses the amounts in the fee structure. Students who already have this invoice are skipped.")} <Link href="/app/fee-structure">{t("Fee structure")}</Link></p>
    <div className="fields"><Select label={t("Term")} name="term" options={terms.map((x) => ({ id: x.id, label: `${x.name}, ${x.year}` }))} defaultValue={term?.id} required /><Select label={t("Class")} name="class" options={classes} blank={t("Choose")} required /><Input label={t("Title")} name="title" defaultValue={term ? `${t("School fees")}, ${term.name} ${term.year}` : ""} required /><Input label={t("Due date")} name="due" type="date" defaultValue={due} required /></div>
    <div><Submit>{t("Create invoices")}</Submit></div></ActionForm></section>;
  return <><Head title={t("Create invoices")} back="/app/invoices" backLabel={t("Invoices")} /><div className="grid-2">{st ? [one, many] : [many, one]}</div></>;
}
