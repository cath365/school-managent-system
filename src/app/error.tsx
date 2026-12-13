"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="gate"><div className="card stack"><h1>Something went wrong</h1><p>The page could not be loaded. Nothing you saved earlier is lost.</p><button className="btn primary" onClick={reset}>Try again</button></div></main>;
}
