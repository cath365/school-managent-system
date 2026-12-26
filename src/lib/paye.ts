import { round2 } from "./format";

/**
 * Zambian taxes on pay: PAYE (to ZRA), NAPSA (pension) and NHIMA (health insurance).
 * Pure functions, covered by tests. The platform owner can correct a year's rates in the owner panel
 * (platform_settings.payroll_tax), so a change in the national budget needs no new release.
 *
 * - PAYE: monthly bands on gross pay (basic salary plus allowances).
 * - NAPSA: a share of gross pay up to a monthly ceiling, paid by the worker and the same again by the school.
 * - NHIMA: a share of basic salary, no ceiling, paid by the worker and the same again by the school.
 */
export type Band = [upTo: number | null, percent: number];
export type TaxRules = { bands: Band[]; napsa: number; ceiling: number; nhima: number };
export type TaxYears = Record<string, TaxRules>;

/** Built-in rates. From January 2024 the first K5,100 a month is tax free; the 2027 budget adds a 39.5% band above K37,000 a month. */
export const TAX_DEFAULTS: TaxYears = {
  "2026": { bands: [[5100, 0], [7100, 20], [9200, 30], [null, 37]], napsa: 5, ceiling: 37236, nhima: 1 },
  "2027": { bands: [[5100, 0], [7100, 20], [9200, 30], [37000, 37], [null, 39.5]], napsa: 5, ceiling: 37236, nhima: 1 },
};

/** The rates for a payroll month: the latest year that starts on or before it. The owner's corrections replace a whole year. */
export function rulesFor(month: string, own: TaxYears = {}): { year: string; rules: TaxRules } {
  const all = { ...TAX_DEFAULTS, ...own }; const y = month.slice(0, 4);
  const years = Object.keys(all).filter((k) => /^\d{4}$/.test(k) && k <= y).sort();
  const year = years.at(-1) ?? Object.keys(TAX_DEFAULTS).sort()[0];
  return { year, rules: all[year] };
}

/** PAYE on a month's taxable pay, band by band. */
export function payeOn(gross: number, bands: Band[]) {
  let tax = 0, from = 0;
  for (const [upTo, pct] of bands) {
    const top = upTo ?? Infinity;
    if (gross > from) tax += (Math.min(gross, top) - from) * pct / 100;
    from = top; if (gross <= top) break;
  }
  return round2(tax);
}

export type Pays = { paysPaye: boolean; paysNapsa: boolean; paysNhima: boolean };
export type Statutory = { paye: number; napsa: number; nhima: number; napsaEmployer: number; nhimaEmployer: number };
export const NO_TAX: Statutory = { paye: 0, napsa: 0, nhima: 0, napsaEmployer: 0, nhimaEmployer: 0 };

/** What comes off one worker's pay this month, and what the school adds on top. */
export function statutory(basic: number, allowances: number, rules: TaxRules, pays: Pays): Statutory {
  const gross = Math.max(0, basic + allowances);
  const napsa = pays.paysNapsa ? round2(Math.min(gross, rules.ceiling) * rules.napsa / 100) : 0;
  const nhima = pays.paysNhima ? round2(Math.max(0, basic) * rules.nhima / 100) : 0;
  return { paye: pays.paysPaye ? payeOn(gross, rules.bands) : 0, napsa, nhima, napsaEmployer: napsa, nhimaEmployer: nhima };
}

/** Whether a school's payslips take these taxes off: "auto" means yes for schools that pay in Zambian kwacha. */
export const PAYROLL_TAX = { auto: "Automatic: on when the school's currency is ZMW", on: "On", off: "Off" } as const;
export const taxOn = (school: { payrollTax: string; currency: string }) => school.payrollTax === "on" || (school.payrollTax === "auto" && school.currency === "ZMW");

/** Checks a year's rates before they are saved. Returns what is wrong, or null. */
export function checkRules(r: TaxRules): string | null {
  if (!r.bands.length || r.bands.length > 8) return "Give between one and eight tax bands.";
  const pct = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
  let last = 0;
  for (const [i, [upTo, p]] of r.bands.entries()) {
    if (!pct(p)) return "Each band's rate must be between 0 and 100 percent.";
    const end = i === r.bands.length - 1;
    if (end !== (upTo === null)) return "Only the last band has no upper limit.";
    if (upTo !== null) { if (!(upTo > last)) return "Each band must end above the one before it."; last = upTo; }
  }
  if (!pct(r.napsa) || !pct(r.nhima)) return "NAPSA and NHIMA rates must be between 0 and 100 percent.";
  if (!(r.ceiling > 0)) return "The NAPSA ceiling must be more than 0.";
  return null;
}

/** Each band with where it starts, for showing a year's rates. */
export function bandRows(bands: Band[]) {
  let from = 0;
  return bands.map(([upTo, percent]) => { const row = { from, upTo, percent }; from = upTo ?? from; return row; });
}

export type Remit = { paye: number; napsa: number; napsaEmployer: number; nhima: number; nhimaEmployer: number; workers: number };
/** What a month's payslips owe ZRA, NAPSA and NHIMA: the workers' share taken off their pay, plus the school's own share. */
export function remitTotals(slips: Statutory[]): Remit {
  const z: Remit = { paye: 0, napsa: 0, napsaEmployer: 0, nhima: 0, nhimaEmployer: 0, workers: 0 };
  for (const p of slips) {
    for (const k of ["paye", "napsa", "napsaEmployer", "nhima", "nhimaEmployer"] as const) z[k] += p[k];
    if (p.paye + p.napsa + p.nhima > 0) z.workers++;
  }
  for (const k of ["paye", "napsa", "napsaEmployer", "nhima", "nhimaEmployer"] as const) z[k] = round2(z[k]);
  return z;
}

/** When each return is due: NAPSA and NHIMA by the 10th of the next month, PAYE by the 14th. */
export function dueDays(month: string) {
  const [y, m] = month.split("-").map(Number); const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { paye: `${next}-14`, napsa: `${next}-10`, nhima: `${next}-10` };
}
