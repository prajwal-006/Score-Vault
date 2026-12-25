const CACHE_NAME = 'scorevault-shell-v86';
const DRIVE_IMAGE_CACHE = 'scorevault-drive-images-v1';
const API_SWR_CACHE = 'scorevault-api-swr-v1';
const NAV_TIMEOUT_MS = 6000;
const DRIVE_IMG_TIMEOUT_MS = 6500;

const APP_SHELL_URLS = [
  '/',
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
  const keep = new Set([CACHE_NAME, DRIVE_IMAGE_CACHE, API_SWR_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !keep.has(key))
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

function fetchWithSwTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Network timeout'));
    }, timeoutMs);
    fetch(request, { signal: controller.signal })
      .then((resp) => {
        clearTimeout(timer);
        resolve(resp);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function isCacheableDriveImage(url) {
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com' && url.pathname.startsWith('/thumbnail')) return true;
  if (host === 'lh3.googleusercontent.com') return true;
  if (host === 'drive.usercontent.google.com') return true;
  return false;
}

function isSwrPublicApi(url) {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.startsWith('/api/public/') ||
    url.pathname.startsWith('/api/catalog/') ||
    url.pathname.startsWith('/api/exams/')
  );
}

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

  // Never cache authenticated APIs, live submits, Firebase/Firestore, Auth, or Razorpay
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

  // 1) Cache-first with timeout for Google Drive exam diagram thumbnails (low-internet ready)
  if (isCacheableDriveImage(url)) {
    event.respondWith(
      caches.open(DRIVE_IMAGE_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetchWithSwTimeout(request, DRIVE_IMG_TIMEOUT_MS)
            .then((response) => {
              if (response && (response.ok || response.type === 'opaque')) {
                cache.put(request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached || Response.error());
        })
      )
    );
    return;
  }

  // 2) Stale-While-Revalidate for read-only public exam/metadata endpoints
  if (isSwrPublicApi(url)) {
    event.respondWith(
      caches.open(API_SWR_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkPromise = fetchWithSwTimeout(request, 6000)
            .then((response) => {
              if (response && response.ok) {
                cache.put(request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached || Response.error());
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (shouldBypassCache(url)) return;

  // 3) HTML navigations: timeout-guarded network-first with instant cached shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithSwTimeout(request, NAV_TIMEOUT_MS)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches
            .match('/')
            .then((r) => r || caches.match(request))
            .then((r) => r || Response.error())
        )
    );
    return;
  }

  // 4) Cache-first for immutable content-hashed Vite bundles (/assets/*) and static media/icons/fonts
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
        return fetchWithSwTimeout(request, 8000)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => Response.error());
      })
    );
    return;
  }

  // 5) Other /assets/* files (non-hashed): Stale-While-Revalidate
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const net = fetchWithSwTimeout(request, 6500)
            .then((response) => {
              if (response && response.ok && response.type === 'basic') {
                cache.put(request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached || Response.error());
          return cached || net;
        })
      )
    );
  }
});

// ---------------------------------------------------------------------------
// Background Sync API — flush offline test submission outbox when online
// ---------------------------------------------------------------------------
self.addEventListener('sync', (event) => {
  if (event.tag === 'scorevault-submission-sync') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'SV_FLUSH_SUBMISSIONS' });
        }
      })
    );
  }
});

// Clear API SWR cache immediately when Admin triggers a fresh Sheet Sync
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'SV_CLEAR_SWR_CACHE') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith('scorevault-api-swr'))
              .map((key) => caches.delete(key))
          )
        )
        .catch(() => undefined)
    );
  }
});

// ---------------------------------------------------------------------------
// Background Web Push Notifications
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Score Vault Update',
    body: 'New mock test update is ready.',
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
