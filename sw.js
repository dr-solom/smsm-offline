/* offline app worker — keeps the pages on the phone so they open with no internet.
   v3: only touches this app's own caches, never fails the install on a storage error,
   and answers the page with a clear "what is actually stored" status. */
const PREFIX = 'smsm-offline-';
const CACHE = PREFIX + 'v3';
const CRITICAL = ['./economics-offline.html', './smsm-exam.html'];
const ASSETS = CRITICAL.concat([
  './manifest.json',
  './manifest-exam.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './'
]);
let FAILED = [];          // assets that could not be stored at install time
let STORAGE_ERROR = null; // set when the cache itself could not be opened (quota, private mode)

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    let cache = null;
    try {
      cache = await caches.open(CACHE);
    } catch (err) {
      STORAGE_ERROR = (err && err.name) || 'cache-unavailable';
    }
    if (cache) {
      await Promise.all(ASSETS.map(async function (u) {
        try {
          await cache.add(new Request(u, { cache: 'reload' }));
        } catch (err) {
          FAILED.push(u);
        }
      }));
    } else {
      FAILED = ASSETS.slice();
    }
    /* the install must succeed even when nothing could be stored */
    try { await self.skipWaiting(); } catch (err) {}
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    } catch (err) {}
    try { await self.clients.claim(); } catch (err) {}
  })());
});

async function status() {
  const out = { ok: false, missing: [], count: 0, failed: FAILED.slice(), error: STORAGE_ERROR };
  try {
    const cache = await caches.open(CACHE);
    const keys = await cache.keys();
    out.count = keys.length;
    const have = keys.map(function (r) {
      const p = new URL(r.url).pathname;
      return p.slice(p.lastIndexOf('/') + 1) || '';
    });
    out.missing = CRITICAL.filter(function (u) { return have.indexOf(u.replace('./', '')) < 0; });
    out.ok = out.missing.length === 0;
  } catch (err) {
    out.error = (err && err.name) || 'cache-unavailable';
    out.missing = CRITICAL.slice();
  }
  return out;
}

self.addEventListener('message', function (e) {
  const data = e.data || {};
  if (data.type === 'status' && e.ports && e.ports[0]) {
    const port = e.ports[0];
    status().then(function (s) { port.postMessage(s); });
  }
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async function () {
    try {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
    } catch (err) {}
    try {
      const res = await fetch(req);
      try {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      } catch (err) {}
      return res;
    } catch (err) {
      try {
        const fallback = await caches.match('./economics-offline.html');
        if (fallback) return fallback;
      } catch (e2) {}
      return new Response('offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
