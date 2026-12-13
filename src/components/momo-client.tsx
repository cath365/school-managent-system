"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { answerPractice, momoStatus } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";

/** Shows a waiting request and checks it every few seconds until the payer answers. */
export function MomoWatch({ id, practice, words }: { id: string; practice: boolean; words: { waiting: string; practice: string; pay: string; decline: string } }) {
  const router = useRouter(); const [, tick] = useState(0);
  useEffect(() => {
    let stop = false; let n = 0;
    const run = async () => {
      if (stop || n++ > 150) return; // about ten minutes
      try { const st = await momoStatus(id); if (st !== "waiting") { router.refresh(); return; } } catch { /* try again */ }
      tick((x) => x + 1); setTimeout(run, 4000);
    };
    const first = setTimeout(run, practice ? 2000 : 4000); return () => { stop = true; clearTimeout(first); };
  }, [id, practice, router]);
  return <div className="stack-s"><p className="small" role="status"><span className="spinner" aria-hidden /> {words.waiting}</p>
    {practice && <div className="note stack-s"><p className="small">{words.practice}</p><div className="row">
      <ActionForm action={answerPractice} className="row"><input type="hidden" name="id" value={id} /><input type="hidden" name="answer" value="pay" /><Submit className="btn primary slim">{words.pay}</Submit></ActionForm>
      <ActionForm action={answerPractice} className="row"><input type="hidden" name="id" value={id} /><input type="hidden" name="answer" value="no" /><Submit className="btn slim">{words.decline}</Submit></ActionForm>
    </div></div>}</div>;
}

type SetupProvider = { id: string; label: string; note: string; settings: { key: string; label: string; hint?: string; secret?: boolean; optional?: boolean }[] };
/** Shows only the boxes the chosen service needs. Saved secrets are never sent to the page. */
export function MomoFields({ providers, current, values, saved, words, children }: {
  providers: SetupProvider[]; current: string; values: Record<string, string>; saved: string[]; children?: ReactNode;
  words: { service: string; off: string; live: string; liveHint: string; keep: string; practiceWarn?: string };
}) {
  const [pick, setPick] = useState(current); const p = providers.find((x) => x.id === pick);
  return <>
    <div className="fields">
      <div><label htmlFor="provider">{words.service}</label><select id="provider" name="provider" value={pick} onChange={(e) => setPick(e.target.value)}><option value="off">{words.off}</option>{providers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
      {p?.settings.map((x) => <div key={`${p.id}-${x.key}`}><label htmlFor={`set_${x.key}`}>{x.label}</label>
        <input id={`set_${x.key}`} name={`set_${x.key}`} type={x.secret ? "password" : "text"} autoComplete="off" required={!x.optional && !(x.secret && pick === current && saved.includes(x.key))}
          defaultValue={x.secret || pick !== current ? "" : values[x.key] ?? ""} placeholder={x.secret && pick === current && saved.includes(x.key) ? words.keep : undefined} />
        {x.hint && <p className="hint">{x.hint}</p>}</div>)}
    </div>
    {p && <p className="muted small">{p.note}</p>}
    {pick === "practice" && words.practiceWarn && <p className="note bad">{words.practiceWarn}</p>}
    {p && pick !== "practice" && <label className="check"><input type="checkbox" name="live" defaultChecked={values.__live === "1"} /> {words.live} <span className="muted small">{words.liveHint}</span></label>}
    {children}
  </>;
}
