import { AutoForm, Columns, PrintButton } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { ledger, monthNames } from "@/lib/ledger";
import { guard } from "@/lib/nav";
export const metadata = { title: "Income and expenses" };
export default async function Accounts({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireSchool(guard("accounts")); const { t } = ctx; const now = ctx.today.slice(0, 4); const y = (await searchParams).year; const year = /^20\d\d$/.test(y ?? "") ? y! : now;
  const l = await ledger(ctx, year); const money = (n: number) => fmtMoney(n, ctx.school.currency); const x = l.totals; const inn = x.fees + x.other, out = x.expenses + x.wages;
  return <><Head title={t("Income and expenses")}><PrintButton>{t("Print")}</PrintButton></Head><AutoForm><div><label htmlFor="year">{t("Year")}</label><select id="year" name="year" defaultValue={year}>{Array.from({ length: 6 }, (_, i) => String(Number(now) - i)).map((v) => <option key={v}>{v}</option>)}</select></div></AutoForm>
    <section className="card"><h2>{t("Money in and out")}, {year}</h2><Columns caption={t("Money in and out")} tableLabel={t("Show as a table")} labels={monthNames(ctx.lang)} format={{ currency: ctx.school.currency }} series={[{ name: t("Money in"), color: "#0e8a55", values: l.income }, { name: t("Money out"), color: "#1f6fb2", values: l.out }]} /></section>
    <div className="grid-2"><section className="card flush"><h2>{t("Summary")}</h2><Table head={["", { num: t("Amount") }]} rows={[[t("School fees"), money(x.fees)], [t("Other income"), money(x.other)], [<b key="a">{t("Total in")}</b>, <b key="b">{money(inn)}</b>], [t("Expenses"), money(x.expenses)], [t("Salaries"), money(x.wages)], [<b key="a">{t("Total out")}</b>, <b key="b">{money(out)}</b>]]} foot={[t("Left over"), money(inn - out)]} /></section>
      <section className="card flush"><h2>{t("Expenses by category")}</h2><Table head={[t("Category"), { num: t("Amount") }]} empty={t("No expenses this year.")} rows={l.cats.map((c) => [c.name ?? t("No category"), money(c.n)])} /></section></div></>;
}
