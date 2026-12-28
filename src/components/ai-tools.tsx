"use client";
/* The teacher tools in the pages teachers already use. The AI drafts; the teacher reads, changes and saves. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import "./assistant.css";
import { ActionForm, Submit } from "./client";
import { addDraftedQuestions, draftComments, draftLesson, draftQuestions, saveLessonPlan, suggestMarks, type DraftQuestion, type LessonDraft } from "@/app/actions/ai";

type Opt = { id: string; label: string };
const Busy = ({ on, text }: { on: boolean; text: string }) => (on ? <span className="small muted ai-wait" role="status">{text}</span> : null);

export type LessonWords = { cls: string; subject: string; none: string; topic: string; topicHint: string; minutes: string; notes: string; notesHint: string; write: string; writing: string; title: string; day: string; objectives: string; activities: string; save: string; again: string; check: string };
export function LessonPlanner({ classes, subjects, today, w }: { classes: Opt[]; subjects: Opt[]; today: string; w: LessonWords }) {
  const [form, setForm] = useState({ classId: classes[0]?.id ?? "", subjectId: "", topic: "", minutes: 40, notes: "" });
  const [plan, setPlan] = useState<LessonDraft | null>(null); const [error, setError] = useState(""); const [busy, start] = useTransition();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: k === "minutes" ? Number(e.target.value) : e.target.value });
  const write = () => start(async () => { setError(""); const r = await draftLesson(form); if (r.ok) setPlan(r.data); else setError(r.error); });
  return <div className="stack" id="ai-lesson">
    <form className="stack" onSubmit={(e) => { e.preventDefault(); write(); }}>
      <div className="fields">
        <div><label htmlFor="al-class">{w.cls}</label><select id="al-class" value={form.classId} onChange={set("classId")} required>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
        <div><label htmlFor="al-subject">{w.subject}</label><select id="al-subject" value={form.subjectId} onChange={set("subjectId")}><option value="">{w.none}</option>{subjects.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
        <div><label htmlFor="al-minutes">{w.minutes}</label><input id="al-minutes" type="number" min={10} max={240} value={form.minutes} onChange={set("minutes")} /></div>
        <div className="wide"><label htmlFor="al-topic">{w.topic}</label><input id="al-topic" value={form.topic} onChange={set("topic")} maxLength={300} required placeholder={w.topicHint} /></div>
        <div className="wide"><label htmlFor="al-notes">{w.notes}</label><textarea id="al-notes" value={form.notes} onChange={set("notes")} maxLength={1500} rows={2} placeholder={w.notesHint} /></div>
      </div>
      <div className="row"><button type="submit" className="btn primary" disabled={busy || !form.classId}>{plan ? w.again : w.write}</button><Busy on={busy} text={w.writing} /></div>
      {error && <p className="note bad" role="alert">{error}</p>}
    </form>
    {plan && <ActionForm key={JSON.stringify(plan)} action={saveLessonPlan}><input type="hidden" name="classId" value={form.classId} /><input type="hidden" name="subjectId" value={form.subjectId} />
      <p className="small muted">{w.check}</p>
      <div className="fields"><div className="wide"><label htmlFor="al-title">{w.title}</label><input id="al-title" name="title" defaultValue={plan.title} maxLength={200} required /></div>
        <div><label htmlFor="al-day">{w.day}</label><input id="al-day" name="day" type="date" defaultValue={today} required /></div>
        <div className="wide"><label htmlFor="al-objectives">{w.objectives}</label><textarea id="al-objectives" name="objectives" defaultValue={plan.objectives} rows={5} /></div>
        <div className="wide"><label htmlFor="al-activities">{w.activities}</label><textarea id="al-activities" name="activities" defaultValue={plan.activities} rows={14} /></div></div>
      <div><Submit>{w.save}</Submit></div></ActionForm>}
  </div>;
}

export type QuestionWords = { title: string; intro: string; topic: string; topicHint: string; choice: string; written: string; write: string; writing: string; add: string; adding: string; points: string; guide: string; right: string; check: string; added: string };
export function AiQuestions({ quizId, w }: { quizId: string; w: QuestionWords }) {
  const router = useRouter(); const [topic, setTopic] = useState(""); const [n, setN] = useState({ choice: 5, written: 1 });
  const [list, setList] = useState<(DraftQuestion & { on: boolean })[]>([]); const [error, setError] = useState(""); const [done, setDone] = useState(""); const [busy, start] = useTransition();
  const write = () => start(async () => { setError(""); setDone(""); const r = await draftQuestions(quizId, { topic, ...n }); if (r.ok) setList(r.data.map((x) => ({ ...x, on: true }))); else setError(r.error); });
  const add = () => start(async () => { setError(""); const r = await addDraftedQuestions(quizId, list.filter((x) => x.on).map(({ on: _, ...x }) => x)); if (r.ok) { setList([]); setDone(w.added.replace("{n}", String(r.data))); router.refresh(); } else setError(r.error); });
  return <section className="card stack" id="ai-questions"><h2>{w.title}</h2><p className="muted">{w.intro}</p>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); write(); }}>
      <div className="fields"><div className="wide"><label htmlFor="aq-topic">{w.topic}</label><textarea id="aq-topic" rows={2} value={topic} maxLength={1500} onChange={(e) => setTopic(e.target.value)} placeholder={w.topicHint} /></div>
        <div><label htmlFor="aq-choice">{w.choice}</label><input id="aq-choice" type="number" min={0} max={20} value={n.choice} onChange={(e) => setN({ ...n, choice: Number(e.target.value) })} /></div>
        <div><label htmlFor="aq-written">{w.written}</label><input id="aq-written" type="number" min={0} max={10} value={n.written} onChange={(e) => setN({ ...n, written: Number(e.target.value) })} /></div></div>
      <div className="row"><button type="submit" className="btn" disabled={busy}>{w.write}</button><Busy on={busy && !list.length} text={w.writing} /></div></form>
    {error && <p className="note bad" role="alert">{error}</p>}{done && <p className="note good" role="status">{done}</p>}
    {list.length > 0 && <div className="ai-draft"><p className="small muted">{w.check}</p>
      {list.map((x, i) => <label key={i} className="check" data-draft={x.kind}><input type="checkbox" checked={x.on} onChange={(e) => setList(list.map((y, k) => (k === i ? { ...y, on: e.target.checked } : y)))} />
        <span><b className="pre">{i + 1}. {x.prompt}</b> <span className="muted small">({x.points} {w.points})</span>
          {x.kind === "choice" ? <ul>{x.options.map((o, k) => <li key={k}>{k === x.answer ? <b>✓ {o}</b> : o}</li>)}</ul> : x.guide && <span className="ai-why" style={{ display: "block" }}>{w.guide}: {x.guide}</span>}</span></label>)}
      <div className="row"><button type="button" className="btn primary" disabled={busy || !list.some((x) => x.on)} onClick={add}>{w.add}</button><Busy on={busy} text={w.adding} /></div></div>}
  </section>;
}

export type MarkWords = { suggest: string; marking: string; done: string };
/** Fills the mark boxes of the attempt page (m_<question>) and writes why under each (why_<question>). The teacher changes any and saves. */
export function AiMarks({ attemptId, w }: { attemptId: string; w: MarkWords }) {
  const [error, setError] = useState(""); const [ok, setOk] = useState(false); const [busy, start] = useTransition();
  const run = () => start(async () => {
    setError(""); setOk(false); const r = await suggestMarks(attemptId); if (!r.ok) return setError(r.error);
    for (const [id, m] of Object.entries(r.data)) { const box = document.getElementById(`m_${id}`) as HTMLInputElement | null; if (box) box.value = String(m.mark); const why = document.getElementById(`why_${id}`); if (why) why.textContent = m.why; }
    setOk(true);
  });
  return <div className="stack-s" id="ai-marks"><div className="row"><button type="button" className="btn" onClick={run} disabled={busy}>{w.suggest}</button><Busy on={busy} text={w.marking} /></div>
    {ok && <p className="note good" role="status">{w.done}</p>}{error && <p className="note bad" role="alert">{error}</p>}</div>;
}

export type CommentWords = { write: string; writing: string; done: string; none: string };
/** Fills the empty comment boxes of the comments page (c_<pupil>). Boxes with something in them are left alone. */
export function AiComments({ termId, classId, w }: { termId: string; classId: string; w: CommentWords }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, start] = useTransition();
  const run = () => start(async () => {
    const empty = [...document.querySelectorAll<HTMLTextAreaElement>("textarea[data-pupil]")].filter((x) => !x.value.trim()); if (!empty.length) return setMsg({ ok: true, text: w.none });
    setMsg(null); const r = await draftComments(termId, classId, empty.map((x) => x.dataset.pupil!)); if (!r.ok) return setMsg({ ok: false, text: r.error });
    let n = 0; for (const box of empty) { const c = r.data[box.dataset.pupil!]; if (c && !box.value.trim()) { box.value = c; n++; } }
    setMsg({ ok: true, text: w.done.replace("{n}", String(n)) });
  });
  return <div className="stack-s" id="ai-comments"><div className="row"><button type="button" className="btn" onClick={run} disabled={busy}>{w.write}</button><Busy on={busy} text={w.writing} /></div>
    {msg && <p className={`note ${msg.ok ? "good" : "bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}</div>;
}
