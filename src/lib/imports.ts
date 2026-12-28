/* What the student, parent and staff imports share: reading the file, finding its columns, and saying what to fix. */
import "server-only";
import { UserError } from "./core";
import { SheetError, readSheet, sheetDay, sheetPhone } from "./sheet";

export type Columns = Record<string, string[]>;
const tidyHead = (h: string) => h.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");

/** The rows of the uploaded file (its first row names the columns), and a reader for one cell by column key. */
export async function readList(f: FormData, cols: Columns, kinds: { days?: string[]; phones?: string[] } = {}) {
  const file = f.get("file"); if (!(file instanceof File) || !file.size) throw new UserError("Choose a CSV or Excel file."); if (file.size > 5_000_000) throw new UserError("That file is too large. Split it into smaller files.");
  let rows: string[][];
  try { rows = await readSheet(file); } catch (e) {
    if (!(e instanceof SheetError)) throw e;
    throw new UserError(e.message === "old" ? "That is an old Excel file. In Excel choose File, Save as, Excel Workbook (.xlsx), then choose the new file." : "That file could not be read. Save it again as an Excel Workbook (.xlsx) or as CSV.");
  }
  const head = (rows.shift() ?? []).map(tidyHead); const at = Object.fromEntries(Object.entries(cols).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  const cell = (r: string[], k: string) => { const v = at[k] >= 0 ? (r[at[k]] ?? "").slice(0, 300) : ""; return kinds.days?.includes(k) ? sheetDay(v) : kinds.phones?.includes(k) ? sheetPhone(v) : v; };
  return { rows, has: (k: string) => at[k] >= 0, cell };
}

/** One message for everything that stops an import: the first five problems, how many more, and a hint. */
export const notImported = (problems: string[], hint = "") => new UserError(`Nothing was imported. ${problems.slice(0, 5).join(" ")}${problems.length > 5 ? ` And ${problems.length - 5} more.` : ""}${hint}`);

export const tidy = (x: string) => x.trim().replace(/\s+/g, " ");
/** Names match whatever their capitals or spacing. */
export const nameKey = (x: string) => tidy(x).toLowerCase();
export const phoneKey = (x: string | null | undefined) => (x ?? "").replace(/\D/g, "");
export const looksLikeEmail = (x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
/** A list for a message: the first twenty, then how many more. */
export const listOf = (xs: string[]) => `${xs.slice(0, 20).join(", ")}${xs.length > 20 ? ` and ${xs.length - 20} more` : ""}`;
