const CACHE_NAME = 'balitrava-admin-v3';
const ASSETS = [
  '/manifest.json'
];

// Install Event
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS).catch(err => console.log('Asset cache warning:', err));
    }).then(() => self.skipWaiting())
  );
});

// Activate Event
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Network First for static media only; NEVER intercept HTML, JS/CSS bundles, or APIs
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) {
    return;
  }

  const url = new URL(e.request.url);

  if (
    e.request.mode === 'navigate' ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('firestore.googleapis.com') ||
    /\.(html?|m?js|css|map)$/i.test(url.pathname)
  ) {
    return;
  }

  const isStatic = url.pathname.match(/\.(gif|png|jpe?g|webp|svg|woff2?|ico)$/) ||
                   url.pathname === '/manifest.json';

  if (!isStatic) {
    return;
  }
  
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Only cache successful standard response types
        if (res.status === 200 && res.type === 'basic') {
          const resClone = res.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(e.request, resClone).catch(() => {});
          });
        }
        return res;
      })
      .catch(async (err) => {
        const cachedResponse = await caches.match(e.request);
        if (cachedResponse) {
          return cachedResponse;
        }
        // Throw actual error to cleanly signal network failure instead of returning undefined (which causes TypeError)
        throw err;
      })
  );
});

function sanitizeNotificationPath(rawUrl) {
  if (typeof rawUrl === 'string') {
    const trimmed = rawUrl.trim();
    if (/^\/(?![/\\])/.test(trimmed)) {
      try {
        const resolved = new URL(trimmed, self.location.origin);
        if (resolved.origin === self.location.origin) {
          return `${resolved.pathname}${resolved.search}${resolved.hash}`;
        }
      } catch {
        return '/admin';
      }
    }
  }
  return '/admin';
}

// Listen to Background Messages or VAPID Push Notifications
self.addEventListener('push', (e) => {
  let data = { title: 'Bali Alert', body: 'New travel activity update!' };
  if (e.data) {
    try {
      data = e.data.json();
    } catch (err) {
      data = { title: 'Bali Alert', body: e.data.text() };
    }
  }

  const options = {
    body: data.body,
    vibrate: [100, 50, 100],
    data: {
      url: sanitizeNotificationPath(data.url)
    }
  };

  e.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Notification Click Event
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const safePath = sanitizeNotificationPath(e.notification.data?.url);
      const parsedTarget = new URL(safePath, self.location.origin);
      const targetUrl =
        parsedTarget.origin === self.location.origin
          ? parsedTarget.href
          : new URL('/admin', self.location.origin).href;
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && client.url.includes('/admin') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
