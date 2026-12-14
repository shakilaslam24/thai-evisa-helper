/*
 * Service worker — makes the CRM installable and quick to open.
 *
 * What it deliberately does NOT do matters more than what it does:
 *
 *   - /api/* is never cached. Everything a staff member decides on comes from
 *     the database, and a cached list of files or invoices is a wrong list.
 *   - /uploads/* is never cached. Those are passport scans and bank
 *     statements; leaving copies in a phone's cache is the kind of thing that
 *     turns a lost phone into a data breach.
 *   - Nothing from a POST, PUT or DELETE is cached, and no response with a
 *     Set-Cookie or an error status is stored.
 *
 * What it caches is the shell: the HTML, the stylesheet, the ES modules and
 * the brand images. That is what makes the app open at once on a weak mobile
 * connection, and what lets it open at all with no signal — it will show the
 * shell and say the connection is gone, rather than a browser error page.
 *
 * Bump CACHE_VERSION on every deploy. The app has no bundler and no hashed
 * filenames, so the version string is what retires the previous copy.
 */
const CACHE_VERSION = 'dreamfly-v1';
const SHELL = [
  '/',
  '/index.html',
  '/css/app.css',
  '/manifest.webmanifest',
  '/assets/brand/favicon.png',
  '/assets/brand/logo-wide-dark.png',
  '/assets/brand/logo-wide-light.png',
  '/assets/brand/icon-192.png',
];

/** Paths that must always go to the network and never be stored. */
function isPrivate(url) {
  return url.pathname.startsWith('/api/')
    || url.pathname.startsWith('/uploads/')
    || url.pathname.startsWith('/backups/')
    || url.pathname === '/track.html'
    || url.searchParams.has('download');
}

/** Static assets worth keeping: the app's own code and pictures. */
function isShellAsset(url) {
  return url.pathname.startsWith('/js/')
    || url.pathname.startsWith('/css/')
    || url.pathname.startsWith('/assets/')
    || url.pathname.startsWith('/vendor/')
    || url.pathname === '/manifest.webmanifest';
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // One missing file must not fail the whole install, so they go in one at a
    // time and a failure is only logged.
    await Promise.all(SHELL.map((path) => cache.add(path).catch(() => {})));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE_VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// The page asks for the new version to take over, rather than it happening
// under someone who is halfway through typing a file.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivate(url)) return;

  // A page load: try the network so a staff member always gets the current
  // app, and fall back to the cached shell when there is no connection.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        // Every in-app route serves the same shell, so it is stored once under
        // /index.html rather than once per #/route the person has visited.
        if (fresh.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put('/index.html', fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cached = await caches.match('/index.html');
        return cached || offlineResponse();
      }
    })());
    return;
  }

  if (!isShellAsset(url)) return;

  // Stale-while-revalidate: serve the stored copy at once, then quietly
  // replace it so the next load has the newer one.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(request);
    const network = fetch(request).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    return cached || await network || offlineResponse();
  })());
});

function offlineResponse() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>No connection</title>'
    + '<style>body{font-family:system-ui,sans-serif;background:#0b1b3a;color:#e9edf6;display:grid;'
    + 'place-items:center;height:100vh;margin:0;text-align:center;padding:24px}h1{font-size:19px;margin:0 0 8px}'
    + 'p{opacity:.75;font-size:14px;margin:0;line-height:1.6}</style>'
    + '<div><h1>No internet connection</h1><p>DreamFly CRM needs a connection to show live records.<br>'
    + 'Reconnect and reload this page.</p></div>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
