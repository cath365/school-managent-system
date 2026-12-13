import { fmtMoment } from "@/lib/format";
export function Thread({ replies, tz, lang, us }: { replies: { id: string; fromPlatform: boolean; authorName: string; body: string; createdAt: Date }[]; tz: string; lang: string; us: string }) {
  return <div className="stack">{replies.map((r) => <div key={r.id} className={`note ${r.fromPlatform ? "good" : ""}`}><p className="small"><b>{r.fromPlatform ? us : r.authorName}</b>, {fmtMoment(r.createdAt, tz, lang)}</p><p className="pre">{r.body}</p></div>)}</div>;
}
