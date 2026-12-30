/* For browser tests without internet: answers for OpenFreeMap with an empty street map, so that the 3D bus map draws. Put `on` to false and it doesn't answer. */
export async function streets(context) {
  const it = { on: true };
  await context.route(/openfreemap\.org/, (r) => (!it.on ? r.abort() : r.request().url().endsWith("/planet")
    ? r.fulfill({ json: { tilejson: "3.0.0", tiles: ["https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14, attribution: "OpenStreetMap" } })
    : r.fulfill({ status: 200, contentType: "application/x-protobuf", body: "" })));
  return it;
}
/** The flat map, as after a tap on "Map": for the checks that look at its lines. */
export const flat = (context) => context.addInitScript(() => { try { if (!localStorage.getItem("bus-map-3d")) localStorage.setItem("bus-map-3d", "map"); } catch { /* no page yet */ } });
