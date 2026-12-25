/* global __STATIC_URLS__, __CACHE_VERSION__ */
'use strict';
const CACHE = 'nazrul-public-' + __CACHE_VERSION__;
const STATIC_URLS = new Set(__STATIC_URLS__);
const CORE = [
  '/offline.html',
  '/offline.js',
  '/manifest.webmanifest',
  '/icons/brand.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const privatePath = (path) => {
  try {
    return /^\/(?:api|socket\.io|admin)(?:\/|$)/i.test(
      decodeURIComponent(path).replace(/\/+/g, '/'),
    );
  } catch {
    return true;
  }
};
const cacheable = (response) =>
  response.ok &&
  response.type === 'basic' &&
  !/no-store|private/i.test(response.headers.get('Cache-Control') || '');
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (const path of CORE) {
        const response = await fetch(
          new Request(path, {
            credentials: 'omit',
            cache: 'reload',
            redirect: 'error',
          }),
        );
        if (!cacheable(response))
          throw new Error('Public offline resources unavailable');
        await cache.put(path, response);
      }
    })(),
  );
  // No skipWaiting: updates must not interrupt a live conversation.
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('nazrul-public-') && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    privatePath(url.pathname) ||
    request.headers.has('Authorization')
  )
    return;
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.status < 500) return response;
        } catch {
          /* Offline public fallback only. */
        }
        return (
          (await (await caches.open(CACHE)).match('/offline.html')) ??
          new Response('Offline · সংযোগ নেই। Please reconnect to continue.', {
            status: 503,
            headers: {
              'Content-Type': 'text/plain;charset=utf-8',
              'Cache-Control': 'no-store',
            },
          })
        );
      })(),
    );
    return;
  }
  if (
    url.search ||
    !STATIC_URLS.has(url.pathname) ||
    request.cache === 'no-store'
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE),
        existing = await cache.match(url.pathname);
      if (existing) return existing;
      const response = await fetch(
        new Request(url.href, { credentials: 'omit', redirect: 'error' }),
      );
      if (cacheable(response)) await cache.put(url.pathname, response.clone());
      return response;
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  if (event.notification.tag !== 'nazrul-chat') return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const guest = windows.find((client) => {
        const url = new URL(client.url);
        return (
          url.origin === self.location.origin && !privatePath(url.pathname)
        );
      });
      if (guest) {
        if (new URL(guest.url).hash !== '#/chat')
          await guest.navigate('/#/chat');
        await guest.focus();
      } else await self.clients.openWindow('/#/chat');
    })(),
  );
});
