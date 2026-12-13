import Link from "next/link";
import { addDays, fmtMonth, weekday } from "@/lib/format";
import type { T } from "@/lib/i18n";
export const gridFor = (month: string) => { const first = `${month}-01`; const start = addDays(first, 1 - weekday(first)); const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1); const n = Math.ceil((weekday(first) - 1 + Number(last.slice(8))) / 7) * 7; return Array.from({ length: n }, (_, i) => addDays(start, i)); };
export function MonthGrid({ month, today, events, t, lang, base }: { month: string; today: string; events: { id: string; title: string; kind: string; startsOn: string; endsOn: string | null }[]; t: T; lang: string; base: string }) {
  const days = gridFor(month); const prev = addDays(`${month}-01`, -1).slice(0, 7), next = addDays(`${month}-01`, 32).slice(0, 7);
  return <><div className="card-head row between"><h2>{fmtMonth(month, lang)}</h2><div className="row"><Link className="btn slim" href={`${base}?month=${today.slice(0, 7)}`}>{t("Today")}</Link><Link className="btn slim" href={`${base}?month=${prev}`} aria-label={t("Previous")}>‹</Link><Link className="btn slim" href={`${base}?month=${next}`} aria-label={t("Next")}>›</Link></div></div>
    <div className="cal">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="dow" key={d}>{t(d)}</div>)}{days.map((d) => { const ev = events.filter((e) => e.startsOn <= d && (e.endsOn ?? e.startsOn) >= d); return <div key={d} className={`day ${d.startsWith(month) ? "" : "out"} ${d === today ? "now" : ""}`}><i>{Number(d.slice(8))}</i>{ev.slice(0, 3).map((e) => <Link key={e.id} href={`/app/events/${e.id}`} className={`ev ${e.kind}`} title={e.title}>{e.title}</Link>)}{ev.length > 3 && <span className="muted">+{ev.length - 3}</span>}</div>; })}</div></>;
}
