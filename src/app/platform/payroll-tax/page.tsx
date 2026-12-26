import { eq } from "drizzle-orm";
import { s } from "@/db";
import { saveTaxRates } from "@/app/actions/platform";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Head } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { today } from "@/lib/format";
import { TAX_DEFAULTS, bandRows, rulesFor, type TaxRules } from "@/lib/paye";
export const metadata = { title: "Payroll tax rates" };

const kw = (n: number) => n.toLocaleString("en", { maximumFractionDigits: 2 });

/** One year's rates as a form. Eight band rows: the last filled row has no upper limit. */
function YearForm({ year, rules }: { year: string; rules: TaxRules | null }) {
  const bands = rules?.bands ?? [];
  return <ActionForm action={saveTaxRates} className="stack-s">
    {rules ? <input type="hidden" name="year" value={year} /> : <div><label htmlFor="new-year">Year the rates start</label><input id="new-year" name="year" inputMode="numeric" pattern="20\d\d" placeholder="2028" required style={{ maxWidth: "8rem" }} /></div>}
    <div className="scroll"><table><thead><tr><th>Band</th><th>Monthly pay up to (K)</th><th>PAYE rate (%)</th></tr></thead><tbody>
      {Array.from({ length: 8 }, (_, i) => { const b = bands[i]; return <tr key={i}><td>{i + 1}</td>
        <td><input name={`upTo${i}`} aria-label={`Band ${i + 1}: up to`} inputMode="decimal" defaultValue={b && b[0] !== null ? b[0] : ""} placeholder={b && b[0] === null ? "No limit" : ""} /></td>
        <td><input name={`percent${i}`} aria-label={`Band ${i + 1}: rate`} inputMode="decimal" defaultValue={b ? b[1] : ""} /></td></tr>; })}
    </tbody></table></div>
    <p className="muted small">Fill the bands from the lowest. Leave "up to" empty on the last band you fill: it covers all pay above. Leave unused rows empty.</p>
    <div className="fields">
      <div><label htmlFor={`napsa-${year}`}>NAPSA rate (%)</label><input id={`napsa-${year}`} name="napsa" inputMode="decimal" defaultValue={rules?.napsa ?? 5} required /><small className="muted">Each side: the worker and the school</small></div>
      <div><label htmlFor={`ceiling-${year}`}>NAPSA ceiling a month (K)</label><input id={`ceiling-${year}`} name="ceiling" inputMode="decimal" defaultValue={rules?.ceiling ?? ""} required /><small className="muted">NAPSA publishes it each January</small></div>
      <div><label htmlFor={`nhima-${year}`}>NHIMA rate (%)</label><input id={`nhima-${year}`} name="nhima" inputMode="decimal" defaultValue={rules?.nhima ?? 1} required /><small className="muted">Each side, on basic salary</small></div>
    </div>
    <div className="row"><Submit>{rules ? `Save ${year}` : "Add the year"}</Submit></div>
  </ActionForm>;
}

export default async function PayrollTax({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const { db, platform } = await requireOwner(); const reset = (await searchParams).reset; const back = reset && /^20\d\d$/.test(reset) ? reset : null; const own = platform.payrollTax ?? {};
  const schools = await db.select({ id: s.schools.id }).from(s.schools).where(eq(s.schools.currency, "ZMW"));
  const all = { ...TAX_DEFAULTS, ...own }; const years = Object.keys(all).sort().reverse(); const now = rulesFor(today().slice(0, 7), own).year;
  return <><Head title="Payroll tax rates" />{back && <p className="note good" id="reset-note">{TAX_DEFAULTS[back] ? `${back} is back to the built-in rates.` : `${back} removed.`}</p>}
    <section className="card stack"><p>Schools' payslips take off PAYE, NAPSA and NHIMA with these rates. A school that charges fees in ZMW has them on by itself; any school can turn them on or off on its Payroll page. {schools.length} {schools.length === 1 ? "school charges" : "schools charge"} in ZMW.</p>
      <p className="muted small">Each payroll month uses the latest year here that starts on or before it. Months before the first year use the first year. PAYE is worked out on basic salary plus allowances; NAPSA on the same, up to the ceiling; NHIMA on basic salary. When the national budget or NAPSA changes a rate, correct it here: schools use it from the next payroll they prepare, and payslips already paid stay as they were.</p></section>
    {years.map((y) => { const r = all[y]; const mine = y in own; return <section className="card stack" key={y} id={`year-${y}`}>
      <div className="card-head row"><h2>{y}</h2>{y === now && <Badge value="good">In use this month</Badge>}<Badge value={mine ? "pending" : "neutral"}>{mine ? "Corrected by you" : "Built in"}</Badge></div>
      <ul className="small">{bandRows(r.bands).map((b) => <li key={b.from}>{b.upTo === null ? `Above K${kw(b.from)}` : `K${kw(b.from)} to K${kw(b.upTo)}`}: {b.percent}%</li>)}<li>NAPSA {r.napsa}% + {r.napsa}% up to K{kw(r.ceiling)} a month; NHIMA {r.nhima}% + {r.nhima}% of basic salary</li></ul>
      <details><summary>Correct {y}</summary><YearForm year={y} rules={r} /></details>
      {mine && <ActionForm action={saveTaxRates} confirm={TAX_DEFAULTS[y] ? `Go back to the built-in rates for ${y}?` : `Remove ${y}?`}><input type="hidden" name="year" value={y} /><input type="hidden" name="reset" value="1" /><div><Submit className="btn slim">{TAX_DEFAULTS[y] ? "Use the built-in rates" : `Remove ${y}`}</Submit></div></ActionForm>}
    </section>; })}
    <section className="card stack" id="add-year"><h2>Add a year</h2><p className="muted small">For a budget that changes the rates from a new year.</p><YearForm year="new" rules={null} /></section></>;
}
