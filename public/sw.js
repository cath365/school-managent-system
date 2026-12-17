/* Shows notifications while the school's site is closed. It stores nothing and doesn't touch page loading. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
const inApp = (c) => /^\/(app|platform)(\/|$)/.test(new URL(c.url).pathname);
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let n; try { n = e.data.json(); } catch { return; }
  const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter(inApp);
  for (const c of open) c.postMessage("alert");
  if (open.some((c) => c.visibilityState === "visible")) return; // the page itself pops up and rings
  await self.registration.showNotification(n.title, { body: n.body, icon: "/icon-192.png", badge: "/icon-192.png", tag: n.id, renotify: true, requireInteraction: true, vibrate: [400, 200, 400, 200, 400, 200, 800], data: n.href });
})()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close(); const to = String(e.notification.data || ""); const href = /^\/(app|platform)\//.test(to) ? to : "/app";
  e.waitUntil((async () => {
    const c = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find(inApp);
    if (c) try { await c.focus(); await c.navigate(href); return; } catch { /* that tab can't be moved: open a new one */ }
    await self.clients.openWindow(href);
  })());
});
