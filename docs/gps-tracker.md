# GPS trackers, road times and the maps

A school bus can be followed three ways:

| How | What it needs | Keeps sending with the phone locked? |
| --- | --- | --- |
| **Drive the bus** page on the driver's phone | Nothing. It is built in. | No: the page must stay open with the screen on |
| **Traccar Client** app on a phone that stays in the bus | A free app and a code from **GPS trackers** | Yes |
| **Tracker box** wired into the bus | A box (about K400–K1,000) with a SIM, and the tracker relay below | Yes, and no phone at all |

Every way sends real GPS positions. Parents and the school see them on **Where is the bus**. A bus with a tracker (app or box) starts a trip by itself when it drives off on a school day (Monday to Friday, 05:00 to 19:00 at the school, more than about 11 km/h or 200 m from where it stood). It ends the trip when it has stood still for 20 minutes. It doesn't start another within 30 minutes of the last one. The driver can still start and end trips on **Drive the bus**, and a tracker keeps the driver's trip on the map when the phone is put away.

The school sets trackers under **Where is the bus → GPS trackers** (administrator only).

## The Traccar Client app

1. On **GPS trackers**, press **Make a code for the Traccar Client app** on the bus.
2. Install **Traccar Client** (free, Android and iPhone) on a phone that stays in the bus, on a charger.
3. In the app set:
   - **Server URL**: the address shown on the page, `https://<site>/tracker`
   - **Device identifier**: the bus's code (`bus-…`)
   - **Location accuracy**: high. **Frequency**: 10 seconds. **Distance**: 0.
4. Turn the service on. On Android, allow it to run in the background and take it out of battery saving.

The code is long and random, so it can send straight to the site. Making a new code stops the old one.

## A tracker box, through the tracker relay

Tracker boxes speak their own protocols over TCP, which Vercel can't take. They send to a [Traccar](https://www.traccar.org) server, the **tracker relay**, which passes each position to the site. It can run on the same small server as the Bila relay (`docs/bila-relay.md`).

```
Tracker box (SIM) → Traccar server (relay, port 5000–5150) → https://<site>/tracker with the tracker key
```

1. Make a tracker key: `openssl rand -hex 32`. In Vercel, set `TRACKER_KEY` to it (Production), and redeploy.
2. On the server, run Traccar:
   ```sh
   sudo docker run -d --restart always --name traccar -p 8082:8082 -p 5000-5150:5000-5150 -p 5000-5150:5000-5150/udp \
     -v /opt/traccar/logs:/opt/traccar/logs -v /opt/traccar/traccar.xml:/opt/traccar/conf/traccar.xml traccar/traccar:latest
   ```
   Open the ports for your boxes' protocol in the firewall (for example 5027 for Teltonika, 5023 for GT06 and Concox).
3. In `/opt/traccar/traccar.xml`, add the forwarding and restart Traccar (`sudo docker restart traccar`):
   ```xml
   <entry key='forward.enable'>true</entry>
   <entry key='forward.type'>json</entry>
   <entry key='forward.url'>https://<site>/tracker</entry>
   <entry key='forward.header'>X-Tracker-Key: <the tracker key></entry>
   ```
4. In Traccar's web page (port 8082), add each box as a device with its **IMEI** as the identifier.
5. Set up the box with its SIM's APN, the server's address and the protocol's port (by SMS, as the box's manual says).
6. On **GPS trackers**, type the box's IMEI on the bus and press **Save the IMEI**.

The page shows each tracker's last position, so the school can see the box is sending. Without the key, the site refuses an IMEI, so nobody can move a bus by guessing one.

## Road times

Without a routing service, "about N minutes" is the straight line plus 30%, at the bus's speed. With one, it is worked out along the real roads, about once a minute a trip, and the page says "by road". Set one of these in Vercel:

- `MAPBOX_TOKEN`: Mapbox. The only one that knows the **traffic**: live and usual, and Zambia is on its list. Tried on real roads in Lusaka, Kitwe and Ndola on 30 December 2026: the times follow the traffic, but it doesn't say which stretch is slow, so there the map has no traffic colours and a way says "+3 min more than usual" instead. Free up to 100,000 ways a month, then $2 for each 1,000 (December 2026). One bus asks about 90 times an hour. Make the token at mapbox.com.
- `ROUTING_URL`: any OSRM server, for example your own on the relay server. `https://router.project-osrm.org` works for trying it out, but it is a demo and must not carry a live school.

## The best way for the driver

**Drive the bus** puts the stops in the fastest order when the trip starts. In the morning the way ends at the school, in the afternoon it starts there: set the place once under **Pick-up points → Where the school is**. With `MAPBOX_TOKEN` the driver sees slow traffic on the map and up to three ways to the next stop; the way is drawn again every minute from where the bus is. A stop is ticked off when the bus stands within 60 metres of it, or by the driver. With `ROUTING_URL` it is the same without traffic. With neither, the way is straight lines, and **Guide me in Google Maps** opens the next stop there, with Google's own traffic.

**Before the start** the driver sees the roads to the first stop, why the first is the best, and how long the whole trip takes; the road tapped there is the one the voice follows. **While driving** the ways are compared again every 2 minutes: each other way shows its time difference on the map, and when the driver chose a slower road, a card offers the faster one.

**The bus learns from its own trips.** Each part really driven, from one stop to the next, is kept: how long it took, how long the bus stood, and the road. Mornings and afternoons are apart, and so are routes and schools. After 5 drives of a part, its minutes are the bus's own (the service's time, corrected by how the bus usually differs from it). A road the drivers took on 3 trips is offered when it is faster than the ones suggested. A place where the bus lost time on at least 3 trips, and on half of those past it, is shown and said before the bus comes there. The orders the stops were driven in before are compared with the others when a trip is planned. A part isn't learned when the phone was silent for 3 minutes in it, or when the stop was ticked by hand. The last 10 drives of each part are kept, 180 days at most, without the driver's name; the way home after the last child is never kept.

**Texts to parents** go by themselves: "the bus is near" from the start, until the school switches it off under SMS; "the bus has left" once the school switches it on. They use the school's own SMS. When too few are left, as many as possible still go, and the administrators are told once a day.

**The voice** speaks from the driver's phone, with the phone's own voice, so it costs nothing: the next stop, which road and why, and every turn. It begins when the trip is started; after opening the page again the driver taps **Start the voice**. It speaks English or French. A driver who leaves the way is given a new one, and another way is only suggested on the road when it wins at least 2 minutes. After the last child the driver is guided to the school in the morning, then home: where the route's morning starts. Families stop seeing the bus then.

Google's own routes can't be drawn on these maps: its terms allow them only on a Google map.

Test: `node tests/routing-stub.mjs 54511 ways`, then start the app with `MAPBOX_TOKEN=test MAPBOX_TEST_URL=http://127.0.0.1:54511` on fresh demo data, and run `node tests/route.mjs <url>`.

### Find the way, and places by their name

**Transport → Find the way** (administrator, front office, proprietor, driver) takes a place typed by its name, or two ("Mtendere East to Helen Kaunda"), and shows up to three roads with their minutes, the names on the map, and the voice that guides there. It is not a trip: no position is sent, nothing is saved, and parents see nothing of it. Each look at the roads, and every 2 minutes on the way, is one question to the road service above.

The same box finds the place where a trip starts, a pick-up point and the school. Zambia's places (about 8,700 areas, towns, villages, schools, clinics, markets, shops and bus stops) are in the app itself, `data/places-zm.tsv`, from OpenStreetMap; other spellings are forgiven. For newer places run `node scripts/places.mjs` once in a while and look at what changed. When the list has fewer than four, for the names of streets, and for schools in other countries, the app asks Photon (photon.komoot.io: OpenStreetMap, free, no key, for fair use): only the words typed and the place to look near, to about 10 km. `PLACES_URL` names your own Photon server instead, or `off`.

A place that OpenStreetMap doesn't know can't be found by its name; anyone can add it at openstreetmap.org.

Test: start the app as above with `PLACES_URL=off` too, on fresh demo data, and run `node tests/places.mjs <url>`.

### Every route by the names of its places

A trip goes by the name of each child's pick-up point: the words the school wrote for the child, or else the nearest known place ("near Victoria Hospital"). The name stands on the map beside the number, on the next stop's card, in the list of children, in the voice ("Next stop: Amina Njoroge, Mtendere East Market.") and on the page of the child's own family. When stops lie close together, a name with no free room on the map is left out until you come closer; its number stays.

A name alone can't be driven to: the place must also be on the map, or the way leaves the child out. So:

- **Transport → Pick-up points** shows for each route how many children have a place ("North road · 2/3"), and lists under **Found by their names** where a written name may be. Tick the right ones and press **Save the ticked places**. Nothing is saved without that press, and a guess that isn't sure is not ticked: a wrong place sends the bus, and the text to the family, to the wrong street.
- The driver's page names the children the way leaves out. During a trip, type the place beside the child's name and press **Put on the way**. **Go here next** changes which child is next.

These guesses use only the list inside the app: no child's place is sent to a search service.

## The 3D map

**Where is the bus** and the driver's page open in 3D: the camera drives behind the bus, over wide roads with lane lines, houses, trees and flyovers, with the way in blue. The driver sees the next turn on a card and on the map, and when the bus gets to the stop; a parent sees how many minutes the bus is from the child's pick-up point. **Show the whole way** looks at everything from above, **Follow the bus** goes back, and the button in the corner makes the map as big as the screen. **Map** gives the flat map, and each phone remembers the choice.

The streets, houses and flyovers are OpenStreetMap's, through OpenFreeMap: free, without a key. Two things are drawn for the look only: the trees, and the lane lines, because the map doesn't say how many lanes a road has. A place OpenStreetMap doesn't know well looks empty: anyone can add its streets and houses at openstreetmap.org. A phone that can't draw 3D, or gets no answer from the street map, shows the flat map by itself; a slow phone gets a softer picture with fewer trees, and a very slow one the flat map until the page is opened again. The first look uses about 0.3 MB of mobile data, and each kilometre through a town about 0.2 MB more; the phone keeps those streets, so the same way the next day uses hardly any.

On both maps the bus drives along its road between two positions, turns at the corners with its nose first, and stands still when it stands, though a phone's place then jumps about: the rules are in `src/lib/bus-move.ts`, and `node tests/move.mjs <url>` measures them in a browser, on fresh demo data.

The code: `src/components/bus-map-3d.tsx` (the map and its camera), `src/components/bus-3d-scene.ts` (trees, flyovers, the bus) and `src/lib/map3d.ts` (colours, road widths and rules).

## Satellite pictures

Where a place is chosen (a pick-up point, the school, the start of a trip) the map has **Map** and **Satellite** buttons, because people find their house on a photo; each phone remembers its choice. The pictures come from Esri. For a live site, make a free ArcGIS Location Platform account (2 million map tiles a month free), make an API key for basemaps, and set `NEXT_PUBLIC_ARCGIS_KEY` in Vercel, then redeploy. Without the key, the older keyless address is used.

## Test

`node tests/routing-stub.mjs 54510`, then start the app with `TRACKER_KEY=relay-test-key-0123456789 ROUTING_URL=http://127.0.0.1:54510` on fresh demo data, and run `node tests/gps.mjs <url> http://127.0.0.1:54510`.
