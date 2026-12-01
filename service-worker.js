self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    console.error("La notificación push no contenía JSON válido.", error);
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "TechNova · nueva reserva";
  const options = {
    body: payload.body || "Hay una nueva reserva para recoger en tienda.",
    tag: payload.tag || "technova-reservation",
    data: { url: payload.url || "/trabajador.html#reservationCenter" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(
    event.notification.data?.url || "/trabajador.html#reservationCenter",
    self.location.origin
  );
  if (target.origin !== self.location.origin) {
    target.href = new URL("/trabajador.html#reservationCenter", self.location.origin).href;
  }

  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windowClients => {
    for (const client of windowClients) {
      if (new URL(client.url).origin === self.location.origin) {
        return client.navigate(target.href).then(() => client.focus());
      }
    }
    return self.clients.openWindow(target.href);
  }));
});
