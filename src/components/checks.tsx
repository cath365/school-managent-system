import type { ReactNode } from "react";
import { Badge, Table } from "@/components/ui";
import { fmtDay, fmtMoment, fmtMoney, fmtNum } from "@/lib/format";
import { KINDS, issues, lastRuns } from "@/lib/reconcile";

/* What the payment checks found, shown the same way to a school and to the platform owner. */
type T = (s: string) => string;
type Issue = Awaited<ReturnType<typeof issues>>[number];
type Run = Awaited<ReturnType<typeof lastRuns>>[number];

export function IssueTable({ rows, t, tz, lang, school, links, act, empty }: { rows: Issue[]; t: T; tz: string; lang: string; school?: boolean; links: (x: Issue) => ReactNode; act?: (x: Issue) => ReactNode; empty: string }) {
  const head = [...(school ? [t("School")] : []), t("Problem"), t("Payment"), { num: t("Amount") }, t("Last seen"), ...(act ? [""] : [])];
  return <Table head={head} empty={empty} rows={rows.map((r) => [
    ...(school ? [r.school ?? t("Platform")] : []),
    <span key="k"><b>{t(KINDS[r.x.kind]?.label ?? r.x.kind)}</b><br /><span className="small">{r.x.detail}</span><br /><span className="muted small">{t(KINDS[r.x.kind]?.help ?? "")}</span>{r.x.status === "resolved" && <><br /><Badge value="closed">{t("Closed")}</Badge> <span className="small">{r.x.resolution} ({r.x.resolvedBy})</span></>}</span>,
    <span key="l">{links(r)}{r.provider && <><br /><span className="muted small">{r.provider}{r.kind2 && r.kind2 !== "fee" ? `, ${r.kind2}` : ""}</span></>}</span>,
    r.x.amount == null ? "" : fmtMoney(r.x.amount, r.x.currency ?? "ZMW"),
    <span key="d" style={{ whiteSpace: "nowrap" }}>{fmtMoment(r.x.status === "resolved" ? r.x.resolvedAt : r.x.seenAt, tz, lang)}</span>,
    ...(act ? [act(r)] : []),
  ])} />;
}

export function RunTable({ rows, t, tz, lang }: { rows: Run[]; t: T; tz: string; lang: string }) {
  return <Table head={[t("When"), t("Days checked"), t("By"), { num: t("Looked at") }, { num: t("Agree") }, { num: t("New problems") }, { num: t("Closed") }, { num: t("Fixed by itself") }, t("Status")]} empty={t("No checks yet.")}
    rows={rows.map((r) => [<span key="w" style={{ whiteSpace: "nowrap" }}>{fmtMoment(r.createdAt, tz, lang)}</span>, `${fmtDay(r.fromDay, lang)} – ${fmtDay(r.toDay, lang)}`, r.by, fmtNum(r.looked), fmtNum(r.matched), fmtNum(r.found), fmtNum(r.closed), fmtNum(r.fixed),
      <span key="s"><Badge value={r.status === "done" ? (r.errors ? "partial" : "good") : r.status === "failed" ? "failed" : "working"}>{t(r.status === "done" ? (r.errors ? "Done, some not checked" : "Done") : r.status === "failed" ? "Failed" : "Running")}</Badge>{r.note && <><br /><span className="muted small">{r.note}</span></>}</span>])} />;
}
