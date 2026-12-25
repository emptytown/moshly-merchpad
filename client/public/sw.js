/**
 * MerchPad's offline copy. The page always comes from the network when there is one; the copy is
 * used only when the network fails or takes too long. A copy is replaced only when every file of
 * the new version has arrived, so a deploy caught halfway never leaves a page without its scripts.
 * API calls are never stored here: sales wait in IndexedDB (client/src/lib/syncWorker.ts).
 */
const CACHE = "merchpad-v1";
const FONTS = "merchpad-fonts-v1";
const PAGE = "/index.html";
const PAGE_WAIT_MS = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    fetch("/", { cache: "no-store" }).then(async (res) => {
      if (!res.ok) throw new Error(`page answered ${res.status}`);
      await keepCopy(await res.text());
      await self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE && n !== FONTS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(font(event, request));
  } else if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  } else if (request.mode === "navigate") {
    event.respondWith(page(event, request));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then((copy) => copy || fetch(request)));
  }
});

/** The network's page, or the copy if it fails or is too slow. */
async function page(event, request) {
  const network = fetch(request, { cache: "no-store" });
  event.waitUntil(
    network.then((res) => (res.ok ? res.clone().text().then(keepCopy) : null)).catch(() => {})
  );
  const copy = await caches.match(PAGE, { cacheName: CACHE });
  if (!copy) return network;
  const tooSlow = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS));
  const res = await Promise.race([network.catch(() => null), tooSlow]);
  return res && res.status < 500 ? res : copy;
}

const FILE = /\/assets\/[\w.-]+\.\w+/g;

/** Stores a version of the page with all its files, and drops the files of older versions. */
async function keepCopy(html) {
  const cache = await caches.open(CACHE);
  const current = await cache.match(PAGE);
  if (current && (await current.text()) === html) return;

  const files = new Set();
  const pending = html.match(FILE) || [];
  while (pending.length > 0) {
    const path = pending.pop();
    if (files.has(path)) continue;
    files.add(path);
    let res = await cache.match(path);
    if (!res) {
      res = await fetch(path);
      // The server answers an unknown path with the page itself
      const isPage = (res.headers.get("content-type") || "").includes("text/html");
      if (!res.ok || isPage) throw new Error(`${path} is not available`);
      await cache.put(path, res.clone());
    }
    if (/\.(js|css)$/.test(path)) pending.push(...((await res.text()).match(FILE) || []));
  }
  await cache.put(PAGE, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));

  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname !== PAGE && !files.has(pathname)) await cache.delete(request);
  }
}

/** The stored font at once, refreshed in the background. */
async function font(event, request) {
  const cache = await caches.open(FONTS);
  const copy = await cache.match(request);
  const network = fetch(request).then(async (res) => {
    if (res.ok || res.type === "opaque") await cache.put(request, res.clone());
    return res;
  });
  if (!copy) return network;
  event.waitUntil(network.catch(() => {}));
  return copy;
}
