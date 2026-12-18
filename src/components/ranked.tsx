import type { ReactNode } from "react";
import { Table } from "@/components/ui";
import { fmtNum } from "@/lib/format";

/** A ranked list: each row's share is drawn as a thin bar, and the exact number is written next to it. */
export function Ranked({ rows, empty, head, unit }: { rows: { name: ReactNode; people: number; extra?: ReactNode }[]; empty: string; head: string[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.people));
  return <Table head={head.map((h, i) => (i === 0 ? h : { num: h }))} empty={empty} rows={rows.map((r) => [<span key="n" className="rank" title={`${fmtNum(r.people)} ${unit}`}><span>{r.name}</span><i style={{ width: `${Math.max(2, (r.people / max) * 100)}%` }} aria-hidden /></span>, fmtNum(r.people), ...(r.extra !== undefined ? [r.extra] : [])])} />;
}
