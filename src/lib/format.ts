export function fmtMoney(amount: number | null | undefined, currency: string) {
  const n = Number(amount ?? 0); // whole amounts without cents, others always with two: 3,612.50
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 }).format(n).replace(/ /g, " ");
  } catch { return `${currency} ${n.toLocaleString("en")}`; }
}
export const fmtNum = (n: number) => new Intl.NumberFormat("en").format(n);

const locale = (lang: string) => (lang === "fr" ? "fr-FR" : lang === "sw" ? "sw-KE" : "en-GB");

/** Calendar days ("2026-01-31") are formatted in UTC so they never shift. */
export function fmtDay(day: string | null | undefined, lang = "en") {
  if (!day) return "";
  return new Intl.DateTimeFormat(locale(lang), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}
export function fmtMoment(d: Date | null | undefined, tz = "UTC", lang = "en", withTime = true) {
  if (!d) return "";
  return new Intl.DateTimeFormat(locale(lang), { day: "numeric", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone: safeTz(tz) }).format(d);
}
export const fmtTime = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");
export function fmtMonth(month: string, lang = "en") {
  return new Intl.DateTimeFormat(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

export function safeTz(tz: string | null | undefined) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz || "UTC" }); return tz || "UTC"; } catch { return "UTC"; }
}
/** Today as YYYY-MM-DD in the school's own time zone. */
export function today(tz = "UTC") {
  return new Intl.DateTimeFormat("en-CA", { timeZone: safeTz(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** ISO weekday, Monday = 1. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
