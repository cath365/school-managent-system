import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveTracker } from "@/app/actions/bus";
import { ActionForm, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
import { guard } from "@/lib/nav";
import { siteUrl } from "@/lib/social";
import { STILL_MS, isAppCode } from "@/lib/tracker";
export const metadata = { title: "GPS trackers" };

/** Each bus's GPS tracker: the Traccar Client app on a phone that stays in the bus, or a tracker box through the relay. lib/tracker.ts */
export default async function Trackers() {
  const ctx = await requireSchool(guard("bus/trackers")); const { t } = ctx;
  const [buses, routes, url] = await Promise.all([
    ctx.db.select().from(s.vehicles).where(eq(s.vehicles.schoolId, ctx.sid)).orderBy(asc(s.vehicles.plate)),
    ctx.db.select({ name: s.routes.name, vehicleId: s.routes.vehicleId }).from(s.routes).where(eq(s.routes.schoolId, ctx.sid)).orderBy(asc(s.routes.name)), siteUrl(),
  ]);
  const relay = (process.env.TRACKER_KEY?.trim().length ?? 0) >= 16; const address = `${url}/tracker`; const now = Date.now();
  return <><Head title={t("GPS trackers")} back="/app/bus" backLabel={t("Where is the bus")} />
    <p className="muted">{t("A tracker shows where the bus is all the time, even when the driver's phone is locked or off. A bus with a tracker starts its trip by itself when it drives off on a school day, and ends it when it has stood still for 20 minutes. The driver can still start and end trips on Drive the bus.")}</p>
    {!buses.length && <p className="note">{t("No vehicles yet.")} <Link href="/app/vehicles">{t("Vehicles")}</Link></p>}
    {buses.map((v) => {
      const on = routes.filter((r) => r.vehicleId === v.id).map((r) => r.name); const seen = v.seenAt ? now - v.seenAt.getTime() : null; const app = isAppCode(v.tracker);
      return <section key={v.id} className="card stack-s" id={`tracker-${v.id}`} data-tracker={v.tracker ?? ""}>
        <h2>{v.plate}{v.model && <span className="muted"> · {v.model}</span>}</h2>
        <p className="small muted">{on.length ? `${t("Route")}: ${on.join(", ")}` : <>{t("This bus has no route, so its tracker can't start trips.")} <Link href="/app/routes">{t("Transport routes")}</Link></>}</p>
        {v.tracker ? <>
          <p><b>{t(app ? "Traccar Client app" : "Tracker box")}</b>: <code className="tracker-id">{v.tracker}</code></p>
          <p className={seen === null ? "small muted" : seen > STILL_MS ? "small bad" : "small good"} data-seen={v.seenAt?.toISOString() ?? ""}>{seen === null ? t("Nothing has come from this tracker yet.") : `${t("Last position")}: ${fmtMoment(v.seenAt, ctx.tz, ctx.lang)}${v.seenAccuracy !== null ? ` · ${t("Accurate to about")} ${Math.round(v.seenAccuracy)} m` : ""}${v.seenSpeed !== null ? ` · ${Math.round(v.seenSpeed * 3.6)} km/h` : ""}`}</p>
          {!app && !relay && <p className="note bad small">{t("A tracker box sends through the tracker relay, which isn't set up yet. Until it is, nothing comes from this box.")}</p>}
        </> : <p className="small muted">{t("No tracker yet.")}</p>}
        <ActionForm action={saveTracker}><input type="hidden" name="vehicle" value={v.id} />
          <div className="fields"><div><label htmlFor={`tr-${v.id}`}>{t("Tracker box IMEI")}</label><input id={`tr-${v.id}`} name="tracker" inputMode="numeric" defaultValue={v.tracker && !app ? v.tracker : ""} placeholder="356307042441013" /></div></div>
          <div className="row" style={{ flexWrap: "wrap" }}><Submit name="do" value="save" className="btn slim">{t("Save the IMEI")}</Submit><Submit name="do" value="code" className="btn slim">{t(app ? "Make a new app code" : "Make a code for the Traccar Client app")}</Submit>
            {v.tracker && <Submit name="do" value="remove" className="btn slim">{t("Remove the tracker")}</Submit>}</div>
        </ActionForm>
      </section>;
    })}
    <section className="card stack-s" id="tracker-app"><h2>{t("With the Traccar Client app")}</h2>
      <p className="small">{t("Free, on Android and iPhone. Use a phone that stays in the bus, on a charger. It keeps sending with the screen locked.")}</p>
      <ol className="small stack-s"><li>{t("Make a code for the bus above.")}</li><li>{t("Install Traccar Client from the Play Store or the App Store.")}</li>
        <li>{t("In the app, set the server address to")} <code id="tracker-address">{address}</code></li><li>{t("Set the device identifier to the bus's code.")}</li>
        <li>{t("Set the accuracy to high and the frequency to 10 seconds, and turn the service on.")}</li><li>{t("On Android, let the app run in the background without battery limits.")}</li></ol>
    </section>
    <section className="card stack-s" id="tracker-box"><h2>{t("With a tracker box")}</h2>
      <p className="small">{t("A box wired into the bus works with the engine, without any phone. It sends through the tracker relay, a small server the platform runs. Save the box's IMEI above, then ask the platform to add the box to the relay.")}</p>
      <p className={relay ? "small good" : "small muted"} id="relay-state">{t(relay ? "The tracker relay is set up." : "The tracker relay isn't set up yet.")}</p>
    </section>
  </>;
}
