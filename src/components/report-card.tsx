import type { ReactNode } from "react";
import { reportStyle, type ReportStyle } from "@/lib/papers";
import { Crest, Watermark, paperVars, type PaperSchool } from "./certificate";

/* Report cards. Like certificates, everything is measured against the width of the page. */

export type ReportRow = { subject: string; marks: string[]; pct: number; grade: string; remark: string; average: number | null };
export type ReportData = {
  student: { name: string; number: string; photo: string | null; born: string; cls: string }; term: string; year: string; exams: string[]; rows: ReportRow[];
  overall: { average: number; grade: string; remark: string; place: number; of: number } | null; days: { here: number; all: number; late: number; absent: number } | null;
  teacher: string; head: string; scale: { name: string; from: number; remark: string }[]; next: string; printed: string;
};
export type ReportWords = Record<"title" | "student" | "number" | "cls" | "term" | "year" | "born" | "subject" | "result" | "grade" | "remark" | "average" | "classAverage" | "place" | "of" | "attendance" | "days" | "late" | "absent" | "teacher" | "head" | "parent" | "key" | "next" | "printed" | "none" | "teacherSays" | "headSays" | "compare" | "you", string>;
export type ReportProps = { look: ReportStyle | null | undefined; school: PaperSchool; d: ReportData; w: ReportWords; stamp?: ReactNode };

const Stars = ({ pct }: { pct: number }) => { const n = Math.max(1, Math.min(5, Math.round(pct / 20))); return <span className="stars" aria-label={`${n} / 5`}>{[0, 1, 2, 3, 4].map((i) => <svg key={i} viewBox="0 0 20 20" aria-hidden><path d="M10 1.500l2.600 5.600 6 .7-4.500 4.100 1.200 6L10 14.900l-5.300 3 1.200-6L1.400 7.800l6-.7Z" fill={i < n ? "#ffb627" : "#e3e6eb"} /></svg>)}</span>; };

/** Bars of this student next to the class average, one pair for each subject. */
function Chart({ rows, w }: { rows: ReportRow[]; w: ReportWords }) {
  const W = 1860, H = 430, gap = W / Math.max(rows.length, 1), bar = Math.min(60, gap * 0.32), most = rows.length > 10 ? 8 : rows.length > 7 ? 13 : 16;
  return <figure className="chart"><figcaption>{w.compare} <span className="k1">{w.you}</span> <span className="k2">{w.classAverage}</span></figcaption><svg viewBox={`0 0 ${W + 90} ${H + 90}`} role="img" aria-label={w.compare}>
    {[0, 25, 50, 75, 100].map((y) => <g key={y}><path d={`M80 ${30 + H - (H * y) / 100}h${W}`} stroke="#dfe3ea" strokeWidth="2" /><text x="66" y={40 + H - (H * y) / 100} textAnchor="end" style={{ fontSize: 28 }} fill="#6a7383">{y}</text></g>)}
    {rows.map((r, i) => { const x = 80 + gap * (i + 0.5); return <g key={r.subject}><rect x={x - bar - 3} width={bar} y={30 + H - (H * r.pct) / 100} height={(H * r.pct) / 100} rx="5" fill="var(--a)" />{r.average !== null && <rect x={x + 3} width={bar} y={30 + H - (H * r.average) / 100} height={(H * r.average) / 100} rx="5" fill="#c3cad5" />}<text x={x} y={H + 74} textAnchor="middle" style={{ fontSize: rows.length > 7 ? 24 : 29 }} fill="#3d4553">{r.subject.length > most ? `${r.subject.slice(0, most - 1).trim()}.` : r.subject}</text></g>; })}</svg></figure>;
}

export function ReportCard({ look, school, d, w, stamp }: ReportProps) {
  const { template: kind, color, parts, markLook, markSize } = reportStyle(look); const half = kind === "compact"; const junior = kind === "junior";
  const exams = parts.exams && !junior ? d.exams : []; const avg = (parts.average || kind === "detailed") && !junior; const n = d.rows.length;
  const facts: [string, ReactNode][] = [[w.student, d.student.name], [w.number, d.student.number], [w.cls, d.student.cls], [w.term, `${d.term}, ${d.year}`], ...(d.student.born && !half ? [[w.born, d.student.born] as [string, ReactNode]] : [])];
  const sums: [string, ReactNode, string?][] = d.overall ? [[w.average, `${d.overall.average.toFixed(1)}%`], [w.grade, d.overall.grade || "–", d.overall.remark], ...(parts.place ? [[w.place, `${d.overall.place} ${w.of} ${d.overall.of}`] as [string, ReactNode]] : [])] : [];
  if (parts.attendance && d.days) sums.push([w.attendance, `${d.days.here} / ${d.days.all}`, `${w.days}${kind === "detailed" ? `, ${w.late.toLowerCase()} ${d.days.late}, ${w.absent.toLowerCase()} ${d.days.absent}` : ""}`]);
  const photo = parts.photo && d.student.photo ? <img className="ph" src={d.student.photo} alt="" /> : null;
  return <article className={`sheet ${half ? "half" : "port"} grow`} style={paperVars(kind === "formal" ? "charcoal" : color)}><div className={`pg rx rx-${kind}${n > (kind === "detailed" ? 12 : 16) ? " tight" : n > (kind === "detailed" ? 7 : 11) ? " snug" : ""}`}>
    <header><Crest school={school} /><div><b className="sch">{school.name}</b>{school.motto && <i>{school.motto}</i>}<span>{school.line}</span></div>{photo}</header>
    <h1>{w.title}<small>{d.term}, {d.year}</small></h1>
    <dl className="facts2">{facts.filter((_, i) => i !== 3).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {n ? <table><thead><tr><th>{w.subject}</th>{exams.map((e, i) => <th className="n" key={i}>{e}</th>)}{!junior && <th className="n">{w.result}</th>}{avg && <th className="n">{w.classAverage}</th>}<th className="c">{w.grade}</th><th>{w.remark}</th></tr></thead>
      <tbody>{d.rows.map((r) => <tr key={r.subject}><td>{r.subject}</td>{exams.map((_, i) => <td className="n" key={i}>{r.marks[i]}</td>)}{!junior && <td className="n"><b>{Math.round(r.pct)}%</b></td>}{avg && <td className="n">{r.average === null ? "" : `${Math.round(r.average)}%`}</td>}<td className="c"><b className="g">{r.grade}</b></td><td>{junior ? <Stars pct={r.pct} /> : r.remark}</td></tr>)}</tbody></table> : <p className="none">{w.none}</p>}
    {sums.length > 0 && <dl className="sums">{sums.map(([k, v, x]) => <div key={k}><dt>{k}</dt><dd>{v}{x && <small>{x}</small>}</dd></div>)}</dl>}
    {kind === "detailed" && n > 0 && <Chart rows={d.rows} w={w} />}
    <div className="says"><div><b>{w.teacherSays}</b><p>{d.teacher}</p></div><div><b>{w.headSays}</b><p>{d.head}</p></div></div>
    {parts.key && d.scale.length > 0 && n > 0 && !junior && <p className="key"><b>{w.key}:</b> {d.scale.map((g, i) => <span key={g.name}><b>{g.name}</b> {i ? `${g.from}–${d.scale[i - 1].from - 1}` : `${g.from}–100`}%{g.remark && ` ${g.remark}`}</span>)}</p>}
    <footer><div className="sg">{w.teacher}</div><div className="sg">{w.head}</div>{parts.parent && <div className="sg">{w.parent}</div>}</footer>
    <p className="end">{parts.next && d.next ? <span>{w.next}: <b>{d.next}</b></span> : <span />}<span>{w.printed} {d.printed}</span></p>{parts.watermark && <Watermark school={school} look={markLook} size={markSize} />}{stamp}</div></article>;
}
