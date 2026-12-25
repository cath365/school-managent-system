/** Shown while the revenue figures are added up. */
export default function Loading() {
  return <div className="stack" aria-busy="true" aria-live="polite"><h1>Revenue</h1><section className="card"><p className="muted">Adding up the commission records…</p></section></div>;
}
