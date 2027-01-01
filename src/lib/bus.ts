/* Where the school bus is. The driver's phone sends its position while a trip is on (Drive the bus); parents of the
   children on the route, and the school, watch it on a map (Where is the bus). When the bus comes near a child's
   pick-up point the family is told once a trip. Pure rules here, so they can be tested; the database part is bus-live.ts. */

export type Point = { lat: number; lng: number };
export const BUS_KINDS = { pickup: "Morning pick-up", dropoff: "Afternoon drop-off" } as const;
export type BusKind = keyof typeof BUS_KINDS;
export const busKind = (x: unknown): BusKind => (x === "dropoff" ? "dropoff" : "pickup");

/** Who may share where the bus is, and who watches every bus of the school. Families watch only their children's buses. */
export const DRIVE_ROLES = ["driver", "admin", "receptionist"];
export const WATCH_ALL_ROLES = ["admin", "receptionist", "proprietor"];
export const FIND_ROLES = [...new Set([...DRIVE_ROLES, ...WATCH_ALL_ROLES, "parent"])]; // who may look for a place by its name: everyone who may put one on a map

export const NEAR_METRES = 1000; // "the bus is near" this far from the pick-up point, as the crow flies
export const ROAD = 1.3; // roads are longer than a straight line
export const SLOW = 25 / 3.6; // metres a second, when the phone gives no speed or the bus is stopped
export const STALE_MS = 3 * 60_000; // no position for this long: shown as "last seen ... ago"
export const OFF_ROAD_MS = 2 * 3600_000; // no position for this long: the trip is over, even if nobody ended it
export const BAD_FIX = 300; // metres: a position this unsure moves the bus on the map but tells nobody
export const TRAIL_MAX = 400;

const rad = (d: number) => (d * Math.PI) / 180;
/** Metres between two points on the earth. */
export function metres(a: Point, b: Point) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** The pick-up points in the order the bus will reach them: the nearest next each time, from where it starts (or the first one). */
export function orderStops<T extends Point>(start: Point | null, spots: T[]): T[] {
  const left = [...spots]; const out: T[] = []; let at: Point | null = start;
  while (left.length) { let k = 0; if (at) { let best = Infinity; left.forEach((p, i) => { const d = metres(at!, p); if (d < best) { best = d; k = i; } }); } const [next] = left.splice(k, 1); out.push(next); at = next; }
  return out;
}
/** The shortest order in straight lines: the nearest next, then turned round wherever that makes the whole way shorter. The way ends at `end` when there is one. */
export function bestOrder<T extends Point>(start: Point | null, spots: T[], end: Point | null): T[] {
  let best = orderStops(start ?? null, spots); if (best.length < 2 || (!start && !end)) return best;
  const long = (o: T[]) => { const w: Point[] = [...(start ? [start] : []), ...o, ...(end ? [end] : [])]; let m = 0; for (let i = 1; i < w.length; i++) m += metres(w[i - 1], w[i]); return m; };
  let now = long(best);
  for (let round = 0, better = true; better && round < 20; round++) { better = false;
    for (let i = 0; i < best.length - 1; i++) for (let j = i + 1; j < best.length; j++) {
      const flip = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)]; const m = long(flip);
      if (m < now - 1) { best = flip; now = m; better = true; }
    } }
  return best;
}
export const AT_STOP = 60; // metres: the bus is at the pick-up point
/** The stops of the way the bus is at now: close by, on a sure position, and not driving past at speed. */
export function stopsHere(bus: Point & { accuracy?: number | null; speed?: number | null }, stops: { id: string; at: [number, number] }[], done: string[]) {
  if ((bus.accuracy ?? 0) > AT_STOP || (bus.speed ?? 0) > 5) return [];
  return stops.filter((p) => !done.includes(p.id) && metres(bus, { lat: p.at[0], lng: p.at[1] }) <= AT_STOP).map((p) => p.id);
}
/** Which way something faces going from a to b: 0 is north, 90 east. */
export function bearing(a: Point, b: Point) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat)), x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}
/** Does it stand? undefined: nobody says how fast it is. */
export const stands = (speed: number | null | undefined) => (typeof speed === "number" ? speed < 0.8 : undefined);
/** Which way the bus faces: from where it was before to where it is, else along the way it will go. */
export function facing(trail: [number, number][], line: [number, number][] = []) {
  let i = trail.length - 2; const end = trail.at(-1); while (i > 0 && metres({ lat: trail[i][0], lng: trail[i][1] }, { lat: end![0], lng: end![1] }) < 20) i--; // two places too close together say little
  const [a, b] = trail.length > 1 ? [trail[i], end!] : line; return a && b ? bearing({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) : 0;
}
/** The part of a line from the point nearest to `p` on: the way after the next stop. */
export function lineAfter(line: [number, number][], p: Point): number {
  let k = 0, best = Infinity; line.forEach(([lat, lng], i) => { const m = metres(p, { lat, lng }); if (m < best - 1) { best = m; k = i; } }); return k;
}

/** Seconds to each point along the way, guessed from straight lines (roads 1.3 times longer, at 25 km/h). */
export const straightLegs = (points: Point[]) => points.slice(1).map((p, i) => Math.round((metres(points[i], p) * ROAD) / SLOW));

/** About how many minutes the bus needs to drive this far. */
export const minutesAway = (m: number, speed?: number | null) => Math.max(1, Math.round((m * ROAD) / (speed && speed > 2 ? speed : SLOW) / 60));
/** A real place: numbers in range, and not the 0,0 that broken phones send. */
export const isPoint = (lat: unknown, lng: unknown): boolean =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6);
/** The way the bus went: a new point only when it moved, further than its place can be wrong, the last TRAIL_MAX kept. */
export function addToTrail(trail: [number, number][], p: Point & { accuracy?: number | null; speed?: number | null }): [number, number][] {
  const last = trail.at(-1); if (last && metres({ lat: last[0], lng: last[1] }, p) < Math.max(stands(p.speed) ? 30 : 15, Math.min(60, p.accuracy ?? 0))) return trail;
  return [...trail, [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lng * 1e6) / 1e6] as [number, number]].slice(-TRAIL_MAX);
}
/** The pick-up points the bus has just come near, whose family wasn't told on this trip. */
export function nearNow<T extends { id: string; lat: number | null; lng: number | null }>(bus: Point & { accuracy?: number | null }, spots: T[], told: string[]) {
  if ((bus.accuracy ?? 0) > BAD_FIX) return [];
  return spots.flatMap((p) => { if (p.lat === null || p.lng === null || told.includes(p.id)) return []; const m = metres(bus, { lat: p.lat, lng: p.lng }); return m <= NEAR_METRES ? [{ ...p, metres: m }] : []; });
}
/** Is a trip still on the road at this time? */
export const onRoad = (trip: { endedAt: Date | null; at: Date | null; createdAt: Date }, now = Date.now()) => !trip.endedAt && now - (trip.at ?? trip.createdAt).getTime() < OFF_ROAD_MS;
/** The morning trip before noon, the afternoon one after. */
export const kindAt = (hour: number): BusKind => (hour < 12 ? "pickup" : "dropoff");
/** What the voice says besides the turns, and the reason shown under the arrow. The voice speaks English or French: the turns come in those. */
export const guideWords = (t: (x: string) => string) => ({
  takeRoad: t("Take {road}."), takeThis: t("Take this way."), theOther: t("the other way"), faster: t("It is {n} minutes faster than {other}."), slower: t("It is {n} minutes slower than {other}."), sameTime: t("It takes about the same time as {other}."),
  otherSlow: t("Traffic makes {other} {n} minutes slower than usual."), addsTime: t("Traffic adds about {n} minutes on this way."), newWay: t("New way."), betterWay: t("The traffic has changed."), voiceOn: t("The voice is on."), metres: t("meters"), kilometres: t("kilometers"),
  fasterNow: t("There is a faster way now."), nextStop: t("Next stop: {name}."), nextStopAt: t("Next stop: {name}, {place}."), nowSchool: t("Every child is on the bus. Now to the school."), nowHome: t("Every child is done. Now drive home."), goingTo: t("To {name}."), arrived: t("You have arrived at {name}."),
  yourBus: t("Your bus took this road on {k} of its last trips, usually in {n} minutes."), slowAhead: t("Often slow ahead at this time: about {n} minutes."),
});
/** The words the bus screens show, in the reader's language. */
export const busWords = (t: (x: string) => string) => ({
  pickup: t(BUS_KINDS.pickup), dropoff: t(BUS_KINDS.dropoff), map: t("Map of the bus"), mapView: t("Map"), satellite: t("Satellite"), byRoad: t("by road"), tracker: t("GPS tracker"), min: t("min"), start: t("Start"), went: t("Where the bus went"), willGo: t("The way it will go"), stopOf: t("Stop {n} of {of} on the way"),
  route: t("Route"), trip: t("Trip"), startHere: t("Where the trip starts"), startHint: t("Tap the map where the bus starts, or use where this phone is. The route keeps it for next time."), startNew: t("A new place to start, kept for next time."), startSaved: t("Where this route started last time."), startSchool: t("The afternoon trip starts at the school."), startOther: t("Another place to start, for this trip only."), startNone: t("No place yet: the way starts at the first pick-up point."),
  toldOnStart: t("When you start, every family on the route is told the bus has left, and about when it reaches their child."), startTrip: t("Start the trip"), spot: t("pick-up point"), driver: t("Driver"), seen: t("Seen"), justNow: t("just now"), minAgo: t("min ago"),
  waiting: t("Waiting for the first position from the driver's phone."), none: t("No bus is on the road now. The bus shows here while the driver shares it."), offline: t("The newest position can't be fetched. Check the internet connection."),
  noSpot: t("No pick-up point on the map yet, so you can't be told when the bus is near."), notOn: t("The bus isn't on the road now."), about: t("The bus is about"), minutes: t("minutes away"),
  here: t("You are here"), finding: t("Finding where the phone is…"), sharing: t("Sharing where the bus is."), sent: t("Positions sent:"), told: t("Families told:"),
  denied: t("The phone doesn't allow this page to know where it is. Allow location for this site in the browser's settings."), noGps: t("This phone or browser can't tell where it is."),
  noNet: t("No internet just now. The position is sent again when it's back."), ended: t("This trip has ended."),
  keepOpen: t("Keep this page open with the screen on while you drive. If you close it or lock the phone, parents stop seeing the bus."), accuracy: t("Accurate to about"),
  end: t("End the trip"), endSure: t("End the trip? Parents stop seeing the bus."), riders: t("Children on this route"), ridersHint: t("At a child's pick-up point, press the button to save it, so the family is told when the bus is near."),
  noSpotYet: t("No pick-up point yet"), spotSet: t("Pick-up point saved"), saveHere: t("Save this spot as the pick-up point"), moveSure: t("This child already has a pick-up point. Move it to where the bus is now?"),
  ...guideWords(t), looking: t("Looking for the best roads…"), bestRoads: t("Best roads to the first stop"), wholeTrip: t("The whole trip takes about {n} minutes ({km})."), guess: t("This is a guess in straight lines, without roads or traffic."), takeIt: t("Take this way"), sameMin: t("same time"), voiceStart: t("Start the voice"), voiceStop: t("Stop the voice"), sayAgain: t("Say it again"), home: t("Home"), toHome: t("Every child is done"), schoolDone: t("At the school, now home"), follow: t("Follow the bus"), wholeWay: t("Show the whole way"), bigMap: t("Big map"), smallMap: t("Small map"), next: t("Next stop"), toSchool: t("To the school"), school: t("School"), allDone: t("Every stop is done."), fastest: t("Fastest now"), otherWay: t("Another way"), via: t("via"), usual: t("more than usual because of traffic"),
  traffic0: t("Light traffic"), traffic1: t("Some traffic"), traffic2: t("Heavy traffic"), slow: t("Slow"), heavy: t("Heavy"), standing: t("Standing still"), 
  noRoads: t("The way is shown as straight lines, without roads or traffic. Open the next stop in Google Maps to be guided."), gmaps: t("Guide me in Google Maps"), gmapsHint: t("While Google Maps is on the screen, parents may stop seeing the bus move, unless the bus has a GPS tracker. Come back to this page at the stop."),
  stopDone: t("Done, next stop"), stopUndo: t("Not done yet"), done: t("Done"), again: t("Find the best order again"), signs: t("Road signs and the police always come before the map. Look at the phone only when the bus is standing."), passed: t("The bus has been at this stop."),
  // Places by name, and Find the way (lib/places.ts, components/place-search.tsx, bus-go.tsx)
  goNext: t("Go here next"), putOnWay: t("Put on the way"), noPlaceYet: t("Not on the map yet, so the way leaves them out:"), putThem: t("Put them on the map"),
  typePlace: t("Type a place, school or area"), findPlace: t("Find a place by its name"), clear: t("Clear"), searching: t("Searching…"), noPlace: t("No place with this name is on the map. Try another spelling or a place near it, or tap the place on the map."), searchOff: t("The search doesn't answer. Check the internet connection."), showWay: t("Show the way"),
  k_area: t("Area"), k_town: t("Town"), k_village: t("Village"), k_school: t("School"), k_clinic: t("Clinic or hospital"), k_market: t("Market or shop"), k_bus: t("Bus stop"), k_fuel: t("Filling station"), k_police: t("Police"), k_church: t("Place of worship"), k_hotel: t("Hotel or lodge"), k_other: "",
  from: t("From"), whereTo: t("Where to?"), myPlace: t("Where I am now"), swap: t("Swap the two places"), onMap: t("Place on the map"), notListed: t("Not in the list? Press Map, then tap the place."), startWay: t("Start"), stopWay: t("Stop"), bestWay: t("Best way to {name}"), arrive: t("You arrive at about {time}."), guideFromHere: t("The voice guides you from where you are. Start from here?"), fromHere: t("Start from where I am"), going: t("On the way to {name}"), there: t("You have arrived."), noWay: t("No road was found, or the road service doesn't answer. This is only a straight line, and the minutes are a guess."), needPlace: t("The phone doesn't say where it is yet. Allow location for this site, or type where you start in the first box."),
  tap: t("Tap the map where the bus picks the child up, or use where this phone is now."), useHere: t("Use where I am now"), save: t("Save the pick-up point"), remove: t("Remove"), removeSure: t("Remove this pick-up point?"),
  ownRoad: t("The road your bus uses"), slowIn: t("Often slow at this time: in {km}, about {n} minutes longer."), learnedNone: t("The app learns from every trip: how long each part really takes, and the roads you use."), learnedFew: t("Learned from {k} trips so far. After about 5 the minutes are your bus's own."), learned: t("The minutes come from your bus's last trips on this route."), slowPlaces: t("Places that are often slow at this time: {k}, about {n} minutes in all."),
});
