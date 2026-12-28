# GPS trackers, road times and satellite maps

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

- `MAPBOX_TOKEN`: Mapbox's Matrix API. Free up to a monthly number of answers, then paid. Make the token at mapbox.com.
- `ROUTING_URL`: any OSRM server, for example your own on the relay server. `https://router.project-osrm.org` works for trying it out, but it is a demo and must not carry a live school.

## Satellite maps

Every bus map has **Map** and **Satellite** buttons, and each phone remembers its choice. Satellite pictures come from Esri. For a live site, make a free ArcGIS Location Platform account (2 million map tiles a month free), make an API key for basemaps, and set `NEXT_PUBLIC_ARCGIS_KEY` in Vercel, then redeploy. Without the key, the older keyless address is used.

## Test

`node tests/routing-stub.mjs 54510`, then start the app with `TRACKER_KEY=relay-test-key-0123456789 ROUTING_URL=http://127.0.0.1:54510` on fresh demo data, and run `node tests/gps.mjs <url> http://127.0.0.1:54510`.
