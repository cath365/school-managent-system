import { saveStamp } from "@/app/actions/papers";
import { StampEditor } from "@/components/stamp-editor";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { INKS, SHAPES, stampDay, stampOf } from "@/lib/stamp";
export const metadata = { title: "Date stamp" };
export default async function DateStampPage() {
  const ctx = await requireSchool(guard("date-stamp")); const { t } = ctx;
  return <><Head title={t("Date stamp")} /><p className="muted">{t("Type your details once. Every time the stamp is used, it shows the date of that day by itself.")}</p>
    <StampEditor start={stampOf(ctx.school.stamp, ctx.school)} day={stampDay(ctx.today, ctx.lang)} action={saveStamp} inks={Object.fromEntries(Object.entries(INKS).map(([k, v]) => [k, t(v.label)]))} shapes={Object.fromEntries(Object.entries(SHAPES).map(([k, v]) => [k, t(v)]))}
      w={{ details: t("Your details"), top: t("Around the top"), topHint: t("Usually the school's name"), bottom: t("Around the bottom"), bottomHint: t("For example your town, P.O. Box or phone"), office: t("Office"), officeHint: t("Optional, for example: Accounts office"), label: t("Word under the date"), labelHint: t("Optional, for example: Received or Approved. Receipts always say Paid."), shape: t("Shape"), ink: t("Ink"), where: t("Stamp these by themselves"), whereHint: t("Each one shows its own date: a receipt the day of the payment, a report card the day it is printed, a certificate the date written on it."), receipts: t("Receipts"), reports: t("Report cards"), certificates: t("Certificates, when no photo of a stamp was added"), save: t("Save the stamp"), today: t("Today it looks like this:"), download: t("Save as a picture"), print: t("Print"), downloadHint: t("A picture of today's stamp, to put in a letter, a document or a WhatsApp message."), file: `${t("Date stamp")} ${ctx.today}` }} /></>;
}
