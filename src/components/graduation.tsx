"use client";
import { memo, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Printer } from "lucide-react";
import { Certificate, type CertWords, type PaperSchool } from "./certificate";
import { StampAt } from "./date-stamp";
import { MOST_NAMES, checkNames, emptyWords, fixName, gradVars, readNames, type Graduate, type NameNote } from "@/lib/graduation";
import type { CertOptions } from "@/lib/papers";
import { certPaper, stampDay, type Stamp } from "@/lib/stamp";

type Group = { id: string; label: string; n: number }; type Words = Record<string, string>;
type Design = { id: string; name: string; template: string; color: string; heading: string; body: string; signs: (string | null)[]; options: CertOptions; clean: boolean };
type Props = { keep: string; load: (classes: string[], past: string[]) => Promise<Omit<Graduate, "on">[]>; today: string; lang: string; session: string; admin: boolean; classes: Group[]; past: Group[]; designs: Design[]; school: PaperSchool; words: CertWords; stamp: Stamp | null; t: Words };
const KEPT_DAYS = 30; const say = (text: string, n: number) => text.replace("{n}", String(n));
const Paper = memo(Certificate);

const Row = memo(function Row({ x, at, notes, t, change }: { x: Graduate; at: number; notes?: NameNote[]; t: Words; change: (key: string, to: Partial<Graduate>) => void }) {
  return <li className={x.on ? "" : "off"}><input type="checkbox" checked={x.on} aria-label={x.name} onChange={(e) => change(x.key, { on: e.target.checked })} /><span className="n">{at}</span><input value={x.name} maxLength={80} aria-label={`${t.student} ${at}`} disabled={!x.on} onChange={(e) => change(x.key, { name: e.target.value })} /><span className="c">{x.cls}</span>{notes && <span className="w">{notes.map((k) => <span key={k} className="badge warn">{t[k]}</span>)}</span>}</li>;
});

/** Everyone who is graduating, in three steps: who, their names, and all the certificates in one go. */
export function GraduationSteps({ keep, load, today, lang, session, admin, classes, past, designs, school, words, stamp, t }: Props) {
  const [step, setStep] = useState(1); const [list, setList] = useState<Graduate[]>([]); const [ready, setReady] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]); const [text, setText] = useState(""); const [cls, setCls] = useState(""); const [busy, setBusy] = useState(false); const [bad, setBad] = useState(""); const [cut, setCut] = useState(false);
  const [only, setOnly] = useState(false); const [again, setAgain] = useState<string[]>([]); const [find, setFind] = useState("");
  const own = designs.find((d) => /graduat|diplom/i.test(`${d.name} ${d.heading} ${d.template}`)); const [pick, setPick] = useState(""); const [day, setDay] = useState(today);
  // Power cuts happen: the list is kept in this browser until the person starts again.
  useEffect(() => { try { const k = JSON.parse(localStorage.getItem(keep) ?? "null"); if (k && Array.isArray(k.list) && k.list.length && Date.now() - k.at < KEPT_DAYS * 864e5) { setList(k.list); setStep(2); if (designs.some((d) => d.id === k.pick)) setPick(k.pick); if (k.day) setDay(k.day); } } catch { /* nothing kept */ } setReady(true); }, [keep, designs]);
  useEffect(() => { if (!ready) return; const wait = setTimeout(() => { try { if (list.length) localStorage.setItem(keep, JSON.stringify({ at: Date.now(), list, pick, day })); else localStorage.removeItem(keep); } catch { /* storage is off or full */ } }, 300); return () => clearTimeout(wait); }, [ready, keep, list, pick, day]);

  const [change] = useState(() => (key: string, to: Partial<Graduate>) => setList((all) => all.map((x) => (x.key === key ? { ...x, ...to } : x))));
  const notes = useMemo(() => checkNames(list), [list]); const going = useMemo(() => list.filter((x) => x.on), [list]); const pasted = useMemo(() => readNames(text), [text]);
  const design = designs.find((d) => d.id === pick) ?? own ?? designs[0]; const go = (n: number) => { setBad(""); setStep(n); scrollTo({ top: 0 }); };

  const collect = async () => {
    if (!ticked.length && !pasted.length) return setBad(t.none); setBusy(true); setBad("");
    try {
      const got = ticked.length ? await load(ticked.filter((x) => !x.includes(":")), ticked.filter((x) => x.includes(":"))) : [];
      const have = new Set(list.map((x) => x.key)); const mark = Date.now().toString(36);
      const next = [...list, ...got.filter((x) => !have.has(x.key)).map((x) => ({ ...x, on: true })), ...pasted.map((name, i) => ({ key: `${mark}-${i}`, on: true, name, cls: cls.trim(), no: "", born: "", joined: "", session }))];
      if (!next.length) return setBad(t.none); setCut(next.length > MOST_NAMES); setList(next.slice(0, MOST_NAMES)); setTicked([]); setText(""); setAgain([]); go(2);
    } catch { setBad(t.problem); } finally { setBusy(false); }
  };
  const restart = () => { if (!confirm(t.sure)) return; setList([]); setAgain([]); setOnly(false); setCut(false); go(1); };
  const see = () => { if (!going.length) return setBad(t.noneOn); if (going.some((x) => !x.name.trim())) return setBad(t.blank); go(3); };

  const few = going.filter((x) => again.includes(x.key)); const shown = few.length ? few : going;
  const sheets = useMemo(() => (step === 3 ? going.map((x) => ({ x, vars: gradVars(x, day, school.name, lang) })) : []), [step, going, day, school.name, lang]);
  const mark = useMemo(() => stamp && <StampAt s={stamp} day={stampDay(day, lang)} at={stamp.place[certPaper(design.template)]} />, [stamp, day, lang, design.template]);
  const missing = step === 3 ? emptyWords(design.body, going) : []; const group = (g: Group) => <label key={g.id} className={ticked.includes(g.id) ? "on" : ""}><input type="checkbox" checked={ticked.includes(g.id)} onChange={(e) => { setBad(""); setTicked((o) => (e.target.checked ? [...o, g.id] : o.filter((k) => k !== g.id))); }} /><span>{g.label}</span><b>{g.n}</b></label>;
  const error = bad && <p className="note bad" role="alert">{bad}</p>;

  return <>
    <ol className="grad-steps no-print">{[t.s1, t.s2, t.s3].map((x, i) => <li key={x} aria-current={step === i + 1 ? "step" : undefined} className={step > i + 1 ? "done" : ""}><b>{i + 1}</b>{x}</li>)}</ol>
    {step === 1 && <section className="card stack no-print">
      <fieldset className="plain"><legend className="label">{t.classes}</legend>{classes.length ? <div className="grad-pick">{classes.map(group)}</div> : <p className="muted">{t.noClasses}</p>}</fieldset>
      {past.length > 0 && <fieldset className="plain"><legend className="label">{t.past}</legend><div className="grad-pick">{past.map(group)}</div></fieldset>}
      <div><label htmlFor="g-text">{t.paste}</label><textarea id="g-text" rows={7} value={text} onChange={(e) => { setText(e.target.value); setBad(""); }} placeholder={"Chanda Mwale\nMutinta Hamoonga\nNatasha Ng'andu"} /><p className="hint">{pasted.length ? <b>{say(t.found, pasted.length)}</b> : t.pasteHint}</p></div>
      {pasted.length > 0 && <div style={{ maxWidth: 320 }}><label htmlFor="g-cls">{t.pasteFor}</label><input id="g-cls" value={cls} maxLength={60} onChange={(e) => setCls(e.target.value)} /><p className="hint">{t.pasteForHint}</p></div>}
      {error}<div className="row"><button type="button" className="btn primary" disabled={busy} aria-busy={busy} onClick={collect}>{busy ? t.loading : t.next}</button>{list.length > 0 && <button type="button" className="btn" onClick={() => go(2)}>{t.back}</button>}</div></section>}

    {step === 2 && <section className="card stack no-print">
      {cut && <p className="note warn">{say(t.tooMany, MOST_NAMES)}</p>}
      <div className="row between"><h2>{say(t.going, going.length)}</h2><div className="row"><button type="button" className="btn slim" onClick={() => go(1)}>{t.more}</button><button type="button" className="btn slim" onClick={restart}>{t.again}</button></div></div>
      {notes.size > 0 && <div className="note warn row between"><b>{say(t.look, notes.size)}</b><label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> {t.only}</label>{[...notes.values()].some((n) => n.includes("caps") || n.includes("small")) && <button type="button" className="btn slim" onClick={() => setList((all) => all.map((x) => (x.on ? { ...x, name: fixName(x.name) } : x)))}>{t.fix}</button>}</div>}
      <label className="check"><input type="checkbox" checked={going.length === list.length} onChange={(e) => { const on = e.target.checked; setList((all) => all.map((x) => ({ ...x, on }))); }} /> {t.all}</label>
      <ol className="grad-names">{list.map((x, i) => (!only || !notes.size || notes.has(x.key)) && <Row key={x.key} x={x} at={i + 1} notes={notes.get(x.key)} t={t} change={change} />)}</ol>
      <p className="hint">{t.spelling} {t.kept}</p>{error}<div className="row grad-go"><button type="button" className="btn primary" onClick={see}>{t.show}</button></div></section>}

    {step === 3 && <><section className="card stack no-print">
      <div className="filters"><div className="grow"><label htmlFor="g-design">{t.design}</label><select id="g-design" value={design.id} onChange={(e) => setPick(e.target.value)}>{designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div><div><label htmlFor="g-day">{t.day}</label><input type="date" id="g-day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></div>{admin && <Link className="btn" href={`/app/certificates/${design.id}/edit`}>{t.change}</Link>}</div>
      {admin && !own && <p className="note">{t.noOwn} <Link href="/app/certificates/new?start=graduation">{t.makeOwn}</Link></p>}
      {missing.length > 0 && <p className="note warn">{t.empty} {missing.map((m) => `${t[m.word]} (${m.n})`).join(", ")}</p>}
      {design.clean ? <><div className="row"><button type="button" className="btn primary big" onClick={() => print()}><Printer size={18} /> {few.length ? t.printFew : t.print} ({shown.length})</button>{few.length > 0 && <button type="button" className="btn" onClick={() => setAgain([])}>{t.clear}</button>}<button type="button" className="btn" onClick={() => go(2)}>{t.back}</button></div>
        <p className="hint">{t.pdf} {t.test}</p>
        <details className="by-hand"><summary>{t.few}</summary><p className="hint">{t.fewHint}</p><input type="search" value={find} placeholder={t.find} aria-label={t.find} onChange={(e) => setFind(e.target.value)} /><div className="grad-few">{going.filter((x) => x.name.toLowerCase().includes(find.trim().toLowerCase())).map((x) => <label key={x.key} className="check"><input type="checkbox" checked={again.includes(x.key)} onChange={(e) => setAgain((o) => (e.target.checked ? [...o, x.key] : o.filter((k) => k !== x.key)))} /> {x.name}</label>)}</div></details></>
        : <><p className="note">{t.buy} {admin && <Link href={`/app/certificates/${design.id}/edit#buy`}>{t.buyIt}</Link>}</p><div className="row"><button type="button" className="btn" onClick={() => go(2)}>{t.back}</button></div></>}
      {admin && going.some((x) => x.id) && <p className="hint">{t.mark} <Link href="/app/promotion">{t.promotion}</Link></p>}</section>
      <div className="sheets lots">{(design.clean ? sheets.filter(({ x }) => !few.length || again.includes(x.key)) : sheets.slice(0, 1)).map(({ x, vars }) => <Paper key={x.key} template={design.template} color={design.color} school={school} heading={design.heading} body={design.body} signs={design.signs} photo={x.photo && `/files/${x.photo}`} vars={vars} w={words} options={design.options} sample={design.clean ? null : t.sample} dateStamp={mark} />)}</div></>}
  </>;
}
