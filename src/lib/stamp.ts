/* A school's date stamp, like the rubber stamp in the office. It always shows the day it is used. */
export const INKS: Record<string, { label: string; ink: string }> = { blue: { label: "Blue", ink: "#1f3fa6" }, violet: { label: "Violet", ink: "#5b2a9e" }, red: { label: "Red", ink: "#c0262d" }, green: { label: "Green", ink: "#137046" }, black: { label: "Black", ink: "#22252b" } };
export const SHAPES: Record<string, string> = { round: "Round", oval: "Oval", box: "Rectangle" };
/** Where the stamp sits on a paper: its middle, in percent of the paper's width (x) and height (y); its width in percent of the paper's width; its tilt in degrees. */
export type Place = { x: number; y: number; size: number; turn: number };
export const PAPERS = ["receipts", "reports", "certificates", "letters"] as const; export type Paper = (typeof PAPERS)[number];
export const PLACE_START: Record<Paper, Place> = { receipts: { x: 74, y: 86, size: 24, turn: -7 }, reports: { x: 52, y: 89, size: 15, turn: -7 }, certificates: { x: 74, y: 80, size: 14, turn: -7 }, letters: { x: 78, y: 87, size: 19, turn: -7 } };
const between = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 10) / 10 : d);
export function placeOf(raw: unknown): Record<Paper, Place> {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  return Object.fromEntries(PAPERS.map((k) => { const p = x[k] && typeof x[k] === "object" ? x[k]! : {}, d = PLACE_START[k]; return [k, { x: between(p.x, 2, 98, d.x), y: between(p.y, 2, 98, d.y), size: between(p.size, 6, 45, d.size), turn: between(p.turn, -45, 45, d.turn) }]; })) as Record<Paper, Place>;
}
/** Letter-style certificates are upright pages, so they keep their own place. */
export const certPaper = (template: string): Paper => (template === "letter" ? "letters" : "certificates");
export type Stamp = { shape: string; ink: string; top: string; bottom: string; office: string; label: string; receipts: boolean; reports: boolean; certificates: boolean; since: string | null; place: Record<Paper, Place> };
type School = { name: string; address: string | null; city: string | null; country: string | null; phone: string | null };
const text = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** What is stored, completed with the school's own details the first time. */
export function stampOf(raw: unknown, school: School): Stamp {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>; const fresh = !Object.keys(x).length; const pick = (k: string, list: object, d: string) => (typeof x[k] === "string" && Object.hasOwn(list, x[k] as string) ? (x[k] as string) : d);
  return { shape: pick("shape", SHAPES, "round"), ink: pick("ink", INKS, "blue"), top: text(fresh ? school.name : x.top, 60), bottom: text(fresh ? [school.city, school.country].filter(Boolean).join(", ") || school.phone || "" : x.bottom, 60), office: text(x.office, 30), label: text(x.label, 20),
    receipts: fresh ? false : x.receipts === true, reports: fresh ? false : x.reports === true, certificates: fresh ? false : x.certificates === true,
    place: placeOf(x.place), since: typeof x.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.since) ? x.since : fresh ? null : "2026-12-16" };
}
export const STAMP_FREE_MONTHS = 3, STAMP_PAID_MONTHS = 3;
const plus = (day: string, months: number) => { const d = new Date(`${day}T00:00:00Z`), n = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months); d.setUTCDate(Math.min(n, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10); };
/** Free for three months from the first save, then each confirmed payment adds three months after the time already covered. */
export function stampTime(since: string | null, paid: string[], today: string) {
  if (!since) return { state: "new" as const, until: null, active: true };
  let until = plus(since, STAMP_FREE_MONTHS); let bought = false; for (const day of [...paid].sort()) { until = plus(day > until ? day : until, STAMP_PAID_MONTHS); bought = true; }
  return { state: today < until ? (bought ? ("paid" as const) : ("free" as const)) : ("ended" as const), until, active: today < until };
}
/** "16 DEC 2026", in the school's language. The day comes from the document, or today in the school's time zone. */
export function stampDay(day: string, lang: string) { const d = new Date(`${day}T12:00:00Z`); const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang, { ...o, timeZone: "UTC" }).format(d).replace(".", ""); return `${f({ day: "2-digit" })} ${f({ month: "short" }).toUpperCase()} ${f({ year: "numeric" })}`; }
