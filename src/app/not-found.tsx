import Link from "next/link";
export default function NotFound() {
  return <main className="gate"><div className="card stack"><h1>Page not found</h1><p>The page may have moved, or the record was removed.</p><Link className="btn primary" href="/app">Go to the dashboard</Link></div></main>;
}
