"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { answerPractice, momoStatus } from "@/app/actions/momo";
import { ActionForm, Submit } from "@/components/client";

/** Shows a waiting request and checks it every few seconds until the payer answers. */
export function MomoWatch({ id, practice, card, words }: { id: string; practice: boolean; card?: boolean; words: { waiting: string; practice: string; pay: string; decline: string } }) {
  const router = useRouter(); const [, tick] = useState(0);
  useEffect(() => {
    let stop = false; let n = 0;
    const run = async () => {
      if (stop || n++ > 150) return; // about ten minutes
      try { const st = await momoStatus(id); if (st !== "waiting") { router.refresh(); return; } } catch { /* try again */ }
      tick((x) => x + 1); setTimeout(run, 4000);
    };
    const first = setTimeout(run, card ? 300 : practice ? 2000 : 4000); return () => { stop = true; clearTimeout(first); };
  }, [id, practice, card, router]);
  return <div className="stack-s"><p className="small" role="status"><span className="spinner" aria-hidden /> {words.waiting}</p>
    {practice && <div className="note stack-s"><p className="small">{words.practice}</p><div className="row">
      <ActionForm action={answerPractice} className="row"><input type="hidden" name="id" value={id} /><input type="hidden" name="answer" value="pay" /><Submit className="btn primary slim">{words.pay}</Submit></ActionForm>
      <ActionForm action={answerPractice} className="row"><input type="hidden" name="id" value={id} /><input type="hidden" name="answer" value="no" /><Submit className="btn slim">{words.decline}</Submit></ActionForm>
    </div></div>}</div>;
}
