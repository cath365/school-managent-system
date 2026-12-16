import { saveReportStyle } from "@/app/actions/papers";
import { ReportStudio } from "@/components/paper-studio";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { PAPER_COLORS, REPORT_ABOUT, REPORT_PARTS, REPORT_TEMPLATES, markNames, reportStyle } from "@/lib/papers";
import { paperSchool, reportWords, sampleReport } from "@/lib/report";
export const metadata = { title: "Report card design" };
export default async function Design() {
  const ctx = await requireSchool(guard("report-design")); const { t } = ctx; const tr = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v)])); const labels = (o: Record<string, { label: string }>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v.label)]));
  return <><Head title={t("Report card design")} back="/app/report-cards" backLabel={t("Report cards")} /><p className="muted">{t("Choose how every report card of your school looks.")}</p>
    <ReportStudio marks={markNames(t)} action={saveReportStyle} look={reportStyle(ctx.school.reportStyle)} school={paperSchool(ctx)} d={sampleReport(ctx)} words={reportWords(ctx)} templates={tr(REPORT_TEMPLATES)} about={tr(REPORT_ABOUT)} colors={labels(PAPER_COLORS)} parts={labels(REPORT_PARTS)} t={{ mark: t("Show the school's logo faintly across the report card"), markTitle: t("Logo watermark"), markLook: t("How strong"), markSize: t("How big"), markNoLogo: t("Your school has no logo yet, so its initials are used. Add your logo in Settings."), color: t("Colour"), design: t("Design"), show: t("What to show"), save: t("Use this design"), example: t("An example with a made-up student.") }} /></>;
}
