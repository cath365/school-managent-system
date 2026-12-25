"use client";
/** The revenue page could not be loaded. No figure is shown rather than a wrong one. */
export default function RevenueError({ retry }: { error: unknown; retry: () => void }) {
  return <section className="card stack"><h1>The revenue figures could not be loaded</h1><p>No figure is shown rather than an incomplete one. Nothing was changed.</p><div><button className="btn primary" onClick={() => retry()}>Try again</button></div></section>;
}
