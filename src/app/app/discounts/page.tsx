import Link from "next/link";
import { and, eq, gte, isNotNull, isNull, or, sql } from "drizzle-orm";
import { s } from "@/db";
import { saveSiblingRules } from "@/app/actions/plans";
import { ActionForm, Submit } from "@/components/client";
import { PLACES } from "@/components/discounts";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { guard } from "@/lib/nav";
import { termList } from "@/lib/report";
import { familyOrder, feeRules, siblingPercent, siblingsOn } from "@/lib/discounts";
import { COVERS } from "@/lib/resources";
export const metadata = { title: "Sibling discounts" };

export default async function Discounts() {
  const ctx = await requireSchool(guard("discounts")); const { t, db, sid } = ctx; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const edit = ["admin", "accountant"].includes(ctx.role); const r = feeRules(ctx.school.feeRules); const on = siblingsOn(r);
  const terms = await termList(ctx); const term = terms.find((x) => x.isCurrent) ?? terms[0];
  const [kids, invs, [awards]] = await Promise.all([
    db.select({ id: s.students.id, first: s.students.firstName, last: s.students.lastName, parentId: s.students.parentId, parent: s.parents.name, level: s.classes.level, cls: s.classes.name, birthDate: s.students.birthDate, admissionNo: s.students.admissionNo })
      .from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.students.schoolId, sid), eq(s.students.status, "active"), isNotNull(s.students.parentId))),
    term ? db.select({ d: s.invoices.discounts }).from(s.invoices).where(and(eq(s.invoices.schoolId, sid), eq(s.invoices.termId, term.id), eq(s.invoices.cancelled, false), sql`${s.invoices.discount} > 0`)) : Promise.resolve([]),
    db.select({ n: sql<number>`count(*)::int` }).from(s.bursaries).where(and(eq(s.bursaries.schoolId, sid), or(isNull(s.bursaries.untilDay), gte(s.bursaries.untilDay, ctx.today))))]);
  // What this term's invoices took off, by kind
  const sums = { bursary: 0, sibling: 0, manual: 0 }; for (const i of invs) for (const d of i.d) sums[d.kind] += d.amount;
  // Families with more than one child at the school, eldest first
  const by = new Map<string, typeof kids>(); for (const k of kids) by.set(k.parentId!, [...(by.get(k.parentId!) ?? []), k]);
  const families = [...by.values()].filter((f) => f.length > 1).map((f) => familyOrder(f)).sort((a, b) => b.length - a.length || a[0].parent.localeCompare(b[0].parent));
  return <><Head title={t("Sibling discounts")}><Link className="btn" href="/app/bursaries">{t("Bursaries")} ({awards.n})</Link></Head>
    <section className="card stack" id="sibling-rules"><h2>{t("Sibling discounts")}</h2>
      <p className="muted small">{t("Children linked to the same parent record are brothers and sisters. The eldest (highest class) pays in full; the others get the percentage for their place. It comes off invoices made from now on, when the box Take off bursaries and sibling discounts is ticked.")}</p>
      <ActionForm action={saveSiblingRules}><fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }} className="stack-s"><div className="fields">
        {(["second", "third", "fourth"] as const).map((k, i) => <div key={k}><label htmlFor={`sib-${k}`}>{t(["Second child (%)", "Third child (%)", "Fourth child and later (%)"][i])}</label><input id={`sib-${k}`} name={k} inputMode="decimal" defaultValue={r.sibling[i] ?? ""} placeholder="0" /></div>)}
        <div><label htmlFor="sib-covers">{t("Comes off")}</label><select id="sib-covers" name="covers" defaultValue={r.siblingCovers}>{Object.entries(COVERS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div></div>
        <label className="check"><input type="checkbox" name="together" defaultChecked={r.together} /> {t("A child with a bursary also gets the sibling discount (otherwise only the larger of the two)")}</label>
        {edit && <div><Submit>{t("Save")}</Submit></div>}</fieldset></ActionForm>
      <p className="small">{on ? t("Sibling discounts are on.") : t("Sibling discounts are off. Enter a percentage to switch them on.")}</p></section>
    {term && <section className="card"><h2>{t("Discounts given")}: {term.name} {term.year}</h2><div className="tiles">
      <div className="tile green"><b>{money(sums.bursary)}</b><span>{t("Bursaries")}</span></div>
      <div className="tile blue"><b>{money(sums.sibling)}</b><span>{t("Sibling discounts")}</span></div>
      <div className="tile neutral"><b>{money(sums.manual)}</b><span>{t("Other discounts")}</span></div></div></section>}
    <section className="card flush"><h2>{t("Families with more than one child")} ({families.length})</h2>
      <Table head={[t("Parent"), t("Children, eldest first"), t("Sibling discount")]} empty={t("No parent has more than one child at the school. Link brothers and sisters to the same parent record.")}
        rows={families.slice(0, 200).map((f) => [<b key="p">{f[0].parent}</b>, <span key="c">{f.map((k, i) => <span key={k.id}>{i > 0 && ", "}{k.first} {k.last} <span className="muted small">({k.cls ?? "-"})</span></span>)}</span>,
          <span key="d">{f.map((k, i) => { const p = siblingPercent(r, i + 1); return <span key={k.id}>{i > 0 && ", "}{i === 0 ? t("pays in full") : `${p}% (${t(PLACES[Math.min(4, i + 1)])})`}</span>; })}</span>])} /></section></>;
}
