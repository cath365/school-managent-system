/** Term results. Pure functions, covered by tests. */
export type Mark = { studentId: string; subjectId: string; examId: string; score: number; maxScore: number };
export type Scale = { name: string; minPercent: number; points: number | null; remark: string | null };

export const percent = (score: number, max: number) => (max > 0 ? (score / max) * 100 : 0);
export function gradeOf(pct: number, scale: Scale[]): Scale | null {
  const shown = Math.round(pct); // graded on the whole number people see on the report
  return [...scale].sort((a, b) => b.minPercent - a.minPercent).find((g) => shown >= g.minPercent) ?? null;
}
/** Percentage per student and subject. Exams are weighted; an exam without a mark is left out rather than counted as zero. */
export function subjectPercents(marks: Mark[], weights: Record<string, number>) {
  const acc = new Map<string, Map<string, { sum: number; weight: number }>>();
  for (const m of marks) {
    const w = weights[m.examId]; if (!w) continue;
    const st = acc.get(m.studentId) ?? acc.set(m.studentId, new Map()).get(m.studentId)!;
    const c = st.get(m.subjectId) ?? { sum: 0, weight: 0 };
    st.set(m.subjectId, { sum: c.sum + percent(m.score, m.maxScore) * w, weight: c.weight + w });
  }
  return new Map([...acc].map(([id, subs]) => [id, new Map([...subs].map(([k, v]) => [k, v.sum / v.weight]))]));
}
/** Average and place in class. Equal averages share a place: 1, 2, 2, 4. */
export function rank(percents: Map<string, Map<string, number>>) {
  const rows = [...percents].map(([studentId, subs]) => ({ studentId, average: [...subs.values()].reduce((a, b) => a + b, 0) / Math.max(1, subs.size) })).sort((a, b) => b.average - a.average);
  const out = new Map<string, { average: number; place: number; of: number }>(); let place = 0;
  rows.forEach((r, i) => { if (!i || r.average.toFixed(2) !== rows[i - 1].average.toFixed(2)) place = i + 1; out.set(r.studentId, { average: r.average, place, of: rows.length }); });
  return out;
}
