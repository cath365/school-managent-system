/* A school's date stamp, like the rubber stamp in the office. It always shows the day it is used. */
export const INKS: Record<string, { label: string; ink: string }> = { blue: { label: "Blue", ink: "#1f3fa6" }, violet: { label: "Violet", ink: "#5b2a9e" }, red: { label: "Red", ink: "#c0262d" }, green: { label: "Green", ink: "#137046" }, black: { label: "Black", ink: "#22252b" } };
export const SHAPES: Record<string, string> = { round: "Round", oval: "Oval", box: "Rectangle" };
export type Stamp = { shape: string; ink: string; top: string; bottom: string; office: string; label: string; receipts: boolean; reports: boolean; certificates: boolean };
type School = { name: string; address: string | null; city: string | null; country: string | null; phone: string | null };
const text = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** What is stored, completed with the school's own details the first time. */
export function stampOf(raw: unknown, school: School): Stamp {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>; const fresh = !Object.keys(x).length; const pick = (k: string, list: object, d: string) => (typeof x[k] === "string" && Object.hasOwn(list, x[k] as string) ? (x[k] as string) : d);
  return { shape: pick("shape", SHAPES, "round"), ink: pick("ink", INKS, "blue"), top: text(fresh ? school.name : x.top, 60), bottom: text(fresh ? [school.city, school.country].filter(Boolean).join(", ") || school.phone || "" : x.bottom, 60), office: text(x.office, 30), label: text(x.label, 20),
    receipts: fresh ? false : x.receipts === true, reports: fresh ? false : x.reports === true, certificates: fresh ? false : x.certificates === true };
}
/** "16 DEC 2026", in the school's language. The day comes from the document, or today in the school's time zone. */
export function stampDay(day: string, lang: string) { const d = new Date(`${day}T12:00:00Z`); const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang, { ...o, timeZone: "UTC" }).format(d).replace(".", ""); return `${f({ day: "2-digit" })} ${f({ month: "short" }).toUpperCase()} ${f({ year: "numeric" })}`; }
