// SchulBuddy Service Worker – nur für Handy-Benachrichtigungen (kein Offline-Cache).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "SchulBuddy", {
    body: d.body || "",
    tag: d.tag || undefined,
    data: { url: d.url || "./" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ziel = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const fenster = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of fenster) {
      if (c.url.startsWith(self.registration.scope)) {
        if ("navigate" in c) { try { await c.navigate(ziel); } catch { /* egal */ } }
        return c.focus();
      }
    }
    return self.clients.openWindow(ziel);
  })());
});
