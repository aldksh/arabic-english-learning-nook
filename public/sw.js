// Offline-first service worker for The Doctor.
// The app shell, its chunks, the fonts and the icons stay on the device, so the app
// opens and works with no connection. Only the AI calls and the Drive backup need
// the network; those are left to the page.
//
// The cache name carries the build id, which the deploy workflow stamps in. A new
// deploy therefore installs a fresh worker, drops the old cache on activate, and takes
// over at once; the page reloads itself once so the new version is what he sees.
const BUILD = "__BUILD__";
const CACHE = `doctor-offline-${BUILD}`;
const SCOPE = self.registration.scope;
const SHELL = new URL("index.html", SCOPE).toString();
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

/** Keep every same-origin file the shell points at, so the first online visit is enough. */
async function keepShellAssets(cache, html) {
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => u.startsWith("/"))
    .map((u) => new URL(u, self.location.origin).toString());
  await Promise.all(
    urls.map(async (url) => {
      try {
        if (await cache.match(url)) return;
        await cache.add(url);
      } catch {
        /* a missing file must not break the install */
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const shell = await fetch(SHELL, { cache: "reload" });
        if (shell.ok) {
          const copy = shell.clone();
          await cache.put(SHELL, shell.clone());
          await cache.put(SCOPE, shell.clone());
          await keepShellAssets(cache, await copy.text());
        }
      } catch {
        /* offline install: nothing to precache yet */
      }
      try {
        const res = await fetch(new URL("precache.json", SCOPE), { cache: "reload" });
        if (res.ok) {
          const list = await res.json();
          await Promise.all(
            list.map(async (rel) => {
              const url = new URL(rel, SCOPE).toString();
              try {
                if (await cache.match(url)) return;
                await cache.add(url);
              } catch {
                /* skip what will not load */
              }
            }),
          );
        }
      } catch {
        /* no precache list in this deploy */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Only throw the old copy away once this build has its own shell cached, so a bad
      // or offline install can never leave the app with nothing to open.
      const cache = await caches.open(CACHE);
      const ready = Boolean(await cache.match(SHELL)) || Boolean(await cache.match(SCOPE));
      if (ready) {
        const names = await caches.keys();
        await Promise.all(
          names.filter((name) => name.startsWith("doctor-offline-") && name !== CACHE).map((name) => caches.delete(name)),
        );
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Pages: the fresh copy while there is a connection, the saved shell when there is not.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          // Straight past the HTTP cache: GitHub Pages caches HTML for minutes, and a
          // stale shell is exactly what makes a new deploy invisible.
          const fresh = await fetch(request, { cache: "no-store" });
          // Only the app shell may become the saved offline copy. A plain page served
          // beside the app (a standalone exam page, say) must not replace it.
          const isShell = !/\.html$/i.test(url.pathname) || /(^|\/)index\.html$/i.test(url.pathname);
          if (fresh.ok && sameOrigin && isShell) {
            const cache = await caches.open(CACHE);
            const copy = fresh.clone();
            await cache.put(SCOPE, fresh.clone());
            await keepShellAssets(cache, await copy.text());
          }
          return fresh;
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match(SCOPE)) || (await cache.match(SHELL)) || Response.error();
        }
      })(),
    );
    return;
  }

  // Fonts never change under one URL.
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(request, fresh.clone());
        return fresh;
      })(),
    );
    return;
  }

  // Our own files: the saved copy first, the network fills in whatever is new.
  if (sameOrigin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(request, fresh.clone());
        return fresh;
      })(),
    );
  }
});
