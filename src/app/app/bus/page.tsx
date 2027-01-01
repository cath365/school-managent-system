import Link from "next/link";
import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { s } from "@/db";
import { saveSpot } from "@/app/actions/bus";
import { BusWatch, SpotPicker } from "@/components/bus";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { DRIVE_ROLES, WATCH_ALL_ROLES, busWords } from "@/lib/bus";
import { liveFor } from "@/lib/bus-live";
export const metadata = { title: "Where is the bus" };
export default async function Bus() {
  const ctx = await requireSchool(guard("bus")); const { t } = ctx; const w = busWords(t); const all = WATCH_ALL_ROLES.includes(ctx.role); const T = s.transportAllocations;
  const [live, mine] = await Promise.all([liveFor(ctx), !all && ctx.children.length ? ctx.db.select({ id: T.id, studentId: T.studentId, stop: T.stop, lat: T.lat, lng: T.lng, route: s.routes.name }).from(T).innerJoin(s.routes, eq(s.routes.id, T.routeId))
    .where(and(eq(T.schoolId, ctx.sid), inArray(T.studentId, ctx.children.map((c) => c.id)), lte(T.fromDay, ctx.today), or(isNull(T.toDay), gte(T.toDay, ctx.today)))) : Promise.resolve([])]);
  const name = new Map(ctx.children.map((c) => [c.id, c.firstName]));
  return <><Head title={t("Where is the bus")}>{DRIVE_ROLES.includes(ctx.role) && <Link className="btn" href="/app/bus/drive">{t("Drive the bus")}</Link>}{all && <Link className="btn" href="/app/bus/go">{t("Find the way")}</Link>}{all && ctx.role !== "proprietor" && <Link className="btn" href="/app/bus/spots">{t("Pick-up points")}</Link>}{PAGES["bus/trackers"].roles.includes(ctx.role) && <Link className="btn" href="/app/bus/trackers">{t("GPS trackers")}</Link>}</Head>
    <p className="muted">{t(all ? "Every school bus on the road now, from the drivers' phones and the GPS trackers." : "Your child's bus while it is on the road. You are told when it comes near the pick-up point.")}</p>
    {!all && !mine.length && <p className="note">{t("Your child has no place on a school bus.")}</p>}
    <BusWatch first={live} w={w} />
    {ctx.role === "parent" && mine.map((m) => <section key={m.id} className="card stack-s" id={`spot-${m.id}`}><h2>{name.get(m.studentId)}: {t("pick-up point")}</h2>
      <p className="small muted">{m.route}{m.stop && ` · ${m.stop}`}</p><SpotPicker place={m.id} name={name.get(m.studentId) ?? ""} lat={m.lat} lng={m.lng} w={w} save={saveSpot} /></section>)}
  </>;
}
