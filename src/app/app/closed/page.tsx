import { redirect } from "next/navigation";
import Link from "next/link";
import { requireSchool } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
export default async function Closed() {
  const ctx = await requireSchool({ evenIfClosed: true }); const { t, rent, platform } = ctx;
  if (rent.open) redirect("/app");
  const admin = ctx.role === "admin"; const stopped = rent.state === "suspended";
  return <div className="card stack" style={{ maxWidth: 640 }}>
    <h1>{t(stopped ? "This school's account is paused" : rent.paid ? "Your subscription has ended" : "Your free trial has ended")}</h1>
    {!stopped && <p>{t("It ended on")} {fmtMoment(rent.end, ctx.tz, ctx.lang, false)}. {t("All of your records are safe.")}</p>}
    {stopped && ctx.school.suspendReason && admin && <p className="note warn">{ctx.school.suspendReason}</p>}
    {admin ? <><p>{t(stopped ? "Please contact us to open it again." : "Choose a plan and send your payment to open the school again.")} {[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</p>
      <div className="row">{!stopped && <Link className="btn primary" href="/app/subscription">{t("Choose a plan")}</Link>}<Link className="btn" href="/app/support">{t("Get help")}</Link><a className="btn" href="/app/backup">{t("Download my data")}</a></div></>
      : <p>{t("Please ask your school's administrator.")}</p>}
  </div>;
}
