import { saveRecordAction } from "@/app/actions/records";
import { CertStudio, type CertRow } from "@/components/paper-studio";
import type { Ctx } from "@/lib/core";
import { CERT_ABOUT, CERT_TEMPLATES, CERT_WORDING, PAPER_COLORS } from "@/lib/papers";
import { certWords, paperSchool, sampleVars } from "@/lib/report";
export function Studio({ ctx, row }: { ctx: Ctx; row: CertRow }) {
  const { t } = ctx; const tr = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v)]));
  return <CertStudio action={saveRecordAction} row={row} school={paperSchool(ctx)} vars={sampleVars(ctx)} words={certWords(ctx)} templates={tr(CERT_TEMPLATES)} about={tr(CERT_ABOUT)} colors={Object.fromEntries(Object.entries(PAPER_COLORS).map(([k, v]) => [k, t(v.label)]))} wording={CERT_WORDING.map((x) => ({ ...x, name: t(x.name), heading: t(x.heading), body: t(x.body) }))} cancel={row.id ? `/app/certificates/${row.id}` : "/app/certificates"}
    t={{ words: t("Wording"), start: t("Start from ready-made wording"), choose: t("Choose"), heading: t("Heading"), body: t("Wording"), bodyHint: `${t("These words are filled in for each student:")} {name}, {class}, {admission_no}, {school}, {date}, {session}, {born}, {joined}`, sign1: t("Signed by"), sign2: t("Second signature"), name: t("Name"), nameHint: t("To find it in your list. It isn't printed."), save: t("Save"), cancel: t("Cancel"), color: t("Colour"), design: t("Design"), sample1: t("Head of school") }} />;
}
