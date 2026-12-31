// STAROX Wire — Service Worker for Web Push Notifications (R1.1)

self.addEventListener("push", (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: "STAROX Wire", body: event.data.text() };
    }
  }

  const title = data.title || "STAROX Wire";
  const options = {
    body: data.body || "You have a new message.",
    icon: data.icon || "/assets/icons/favicon-cropped.png",
    badge: data.badge || "/assets/icons/favicon-cropped.png",
    tag: data.tag || (data.data && data.data.conversationId) || "wire-message",
    data: data.data || { url: "/pmx/wire" },
    renotify: true,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = (event.notification.data && event.notification.data.url) || "/pmx/wire";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      // Focus existing window if open on same origin
      for (const client of windowClients) {
        if ("focus" in client) {
          if (client.url.includes("/pmx/wire")) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }
      }
      // Otherwise open a new tab/window
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
