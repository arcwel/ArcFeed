/* ArcFeed PWA Service Worker notification click handler */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus().then((focused) => {
            const target = focused || client;
            target.postMessage({
              type: 'ARCFEED_OPEN_NOTIFICATION',
              notification: data,
            });
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/').then((opened) => {
          if (opened) {
            setTimeout(() => {
              opened.postMessage({
                type: 'ARCFEED_OPEN_NOTIFICATION',
                notification: data,
              });
            }, 600);
          }
        });
      }
    }),
  );
});
