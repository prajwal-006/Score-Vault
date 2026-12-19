const CACHE_NAME = 'scorevault-shell-v4';
const APP_SHELL_URLS = [
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

function shouldBypassCache(url) {
  const host = url.hostname;
  const pathname = url.pathname;

  // Never intercept Vite dev server source modules, pre-bundled deps, or HMR internals
  if (
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/') ||
    pathname.startsWith('/@') ||
    /\.(ts|tsx|jsx|mjs)$/i.test(pathname) ||
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import')
  ) {
    return true;
  }

  // Never cache backend APIs, live exams, Firebase/Firestore, Auth, or Razorpay payments
  if (pathname.startsWith('/api/')) return true;
  if (
    host.includes('googleapis.com') ||
    host.includes('firebaseio.com') ||
    host.includes('firebaseapp.com') ||
    host.includes('identitytoolkit') ||
    host.includes('securetoken') ||
    host.includes('razorpay.com') ||
    host.includes('accounts.google.com')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (shouldBypassCache(url)) return;

  // Network-first for HTML page navigations so latest deployments load immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match('/') || caches.match(request))
    );
    return;
  }

  // Cache-first for immutable content-hashed Vite bundles (/assets/*) and static media/icons/fonts
  const isImmutableBundle =
    url.pathname.startsWith('/assets/') && /-[a-zA-Z0-9_-]{6,}\.(js|css)$/i.test(url.pathname);
  const isMediaAsset =
    /\.(svg|png|jpg|jpeg|webp|woff2?|ico)$/i.test(url.pathname) ||
    request.destination === 'image' ||
    request.destination === 'font';

  if (isImmutableBundle || isMediaAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        });
      })
    );
    return;
  }

  // Other /assets/* files (non-hashed): network-first with cache fallback
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});

// ---------------------------------------------------------------------------
// Background Web Push Notifications (Works even when closed, offline, or logged out)
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Score Vault Update',
    body: 'New UPSC mock test update is ready.',
    url: '/',
    tag: 'scorevault-alert',
    priority: 'normal',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title:
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title.trim().slice(0, 100)
              : payload.title,
          body:
            typeof parsed.body === 'string' && parsed.body.trim()
              ? parsed.body.trim().slice(0, 320)
              : payload.body,
          url:
            typeof parsed.url === 'string' &&
            parsed.url.startsWith('/') &&
            !parsed.url.startsWith('//')
              ? parsed.url.slice(0, 200)
              : '/',
          tag:
            typeof parsed.tag === 'string' && parsed.tag.trim()
              ? parsed.tag.trim().slice(0, 64)
              : payload.tag,
          priority: parsed.priority === 'urgent' ? 'urgent' : 'normal',
        };
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) {
        payload.body = text.trim().slice(0, 320);
      }
    }
  }

  const options = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: true,
    requireInteraction: payload.priority === 'urgent',
    vibrate: payload.priority === 'urgent' ? [200, 100, 200, 100, 200] : [140, 70, 140],
    data: {
      url: payload.url,
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const safePath = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/';
  const targetUrl = new URL(safePath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client && safePath !== '/') {
            client.navigate(targetUrl).catch(() => undefined);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
