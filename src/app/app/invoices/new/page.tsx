import Link from "next/link";
import { billClass, billExtras, billStudent } from "@/app/actions/finance";
import { ActionForm, Picker, Submit } from "@/components/client";
import { Field, Head, Input, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { addDays } from "@/lib/format";
import { guard } from "@/lib/nav";
import { termList } from "@/lib/report";
import { CHARGE_TYPES } from "@/lib/charges";
import { countExtras, termExtras } from "@/lib/extras";
import { canRead } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
export const metadata = { title: "Create invoices" };
export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ student?: string }> }) {
  const ctx = await requireSchool(guard("invoices/new")); const { t } = ctx; const sid = (await searchParams).student; const cur = ctx.school.currency;
  const [terms, classes, [st]] = await Promise.all([termList(ctx), refOptions(ctx, "classes"), sid ? refOptions(ctx, "students", { ids: [sid] }) : Promise.resolve([])]);
  const term = terms.find((x) => x.isCurrent) ?? terms[0]; const due = addDays(ctx.today, 30);
  const left = term && (ctx.has("hostel") || ctx.has("transport")) ? countExtras(await termExtras(ctx.db, ctx.school, term)) : null;
  const cut = <label className="check"><input type="checkbox" name="discounts" defaultChecked /> {t("Take off bursaries and sibling discounts")} <Link className="small" href="/app/discounts">{t("Sibling discounts")}</Link></label>;
  const one = <section className="card" key="one"><h2>{t("Bill one student")}</h2><ActionForm action={billStudent}>
    <div className="fields"><Field label={t("Student")} required wide id="student"><Picker inputId="student" name="student" kind="students" value={st?.id} label={st?.label} required placeholder={t("Type a name to search")} /></Field><Input label={t("Title")} name="title" required /><Input label={t("Due date")} name="due" type="date" defaultValue={due} required /></div>
    <table><thead><tr><th>{t("Description")}</th><th>{t("Type of charge")}</th><th>{t("Amount")} ({cur})</th></tr></thead><tbody>{[0, 1, 2, 3, 4].map((i) => <tr key={i}><td><input name={`l${i}`} aria-label={`${t("Description")} ${i + 1}`} /></td><td style={{ width: 200 }}><select name={`c${i}`} aria-label={`${t("Type of charge")} ${i + 1}`} defaultValue="fees">{Object.entries(CHARGE_TYPES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></td><td style={{ width: 150 }}><input name={`a${i}`} inputMode="decimal" aria-label={`${t("Amount")} ${i + 1}`} /></td></tr>)}</tbody></table>
    <div style={{ maxWidth: 220 }}><Input label={`${t("Other discount")} (${cur})`} name="discount" inputMode="decimal" /></div>{cut}<div><Submit>{t("Create invoice")}</Submit></div></ActionForm></section>;
  const many = <section className="card" key="many"><h2>{t("Bill a whole class")}</h2><ActionForm action={billClass}>
    <p className="muted">{t("Uses the amounts in the fee structure. Students who already have this invoice are skipped.")} <Link href="/app/fee-structure">{t("Fee structure")}</Link></p>
    <div className="fields"><Select label={t("Term")} name="term" options={terms.map((x) => ({ id: x.id, label: `${x.name}, ${x.year}` }))} defaultValue={term?.id} required /><Select label={t("Class")} name="class" options={classes} blank={t("Choose")} required /><Input label={t("Title")} name="title" defaultValue={term ? `${t("School fees")}, ${term.name} ${term.year}` : ""} required /><Input label={t("Due date")} name="due" type="date" defaultValue={due} required /></div>
    {left && <label className="check"><input type="checkbox" name="extras" defaultChecked /> {t("Add boarding and bus fares for students who board or ride the bus")}</label>}
    {cut}<div><Submit>{t("Create invoices")}</Submit></div></ActionForm></section>;
  const extras = left && <section className="card" key="extras" id="extras"><h2>{t("Bill boarding and bus fares")}</h2><ActionForm action={billExtras}>
    <p className="muted">{t("For students who board or ride the bus in the term and have no boarding or bus fare on an invoice of that term yet. Uses each room's cost per term and each route's fare per term.")} {[["hostel-rooms", "hostel", "Hostel rooms"], ["routes", "transport", "Transport routes"]].filter(([k, m]) => ctx.has(m as "hostel") && canRead(ctx, RESOURCES[k])).map(([k, , label], i) => <span key={k}>{i > 0 && " · "}<Link href={`/app/${k}`}>{t(label)}</Link></span>)}</p>
    <p className={left.students ? "note" : "small muted"} id="extras-left">{left.students ? `${term!.name} ${term!.year}: ${left.boarding} ${t("to bill for boarding")}, ${left.transport} ${t("to bill for bus fares")}.` : t("Everyone who boards or rides the bus this term is already billed for it.")}</p>
    <div className="fields"><Select label={t("Term")} name="term" options={terms.map((x) => ({ id: x.id, label: `${x.name}, ${x.year}` }))} defaultValue={term?.id} required /><Input label={t("Title")} name="title" defaultValue={term ? `${t("Boarding and bus fares")}, ${term.name} ${term.year}` : ""} required /><Input label={t("Due date")} name="due" type="date" defaultValue={due} required /></div>
    {cut}<div><Submit>{t("Create invoices")}</Submit></div></ActionForm></section>;
  return <><Head title={t("Create invoices")} back="/app/invoices" backLabel={t("Invoices")} /><div className="grid-2">{st ? [one, many] : [many, one]}</div>{extras && <div className="grid-2" style={{ marginTop: "1rem" }}>{extras}</div>}</>;
}
