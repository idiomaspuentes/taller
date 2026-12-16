/* Taller service worker: lets the app install and open offline (shell only).
 * Door43 requests are never cached: they are cross-origin and always live. */
// A v3 worker can still write navigation responses while v4 installs.
const CACHE = "taller-shell-v4";
const PREVIOUS = "taller-shell-v3";

/**
 * A built file as it should be: a good answer that is not a page. In the seconds after a publish the host can answer a
 * new file with the app's page (HTML, status 200); kept as the file, the app opened blank on that device for good.
 */
function isBuiltFile(response, file = "") {
  if (!response || !response.ok) return false;
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (file.endsWith(".js")) return type.includes("javascript");
  if (file.endsWith(".css")) return type.startsWith("text/css");
  return !type.startsWith("text/html");
}

// The build stamps the worker itself so a new release triggers installation.
// Keep the previous cache entries for tabs still running older code.
const files = /* RELEASE_FILES */ [];
async function warm(cache) {
  const queue = [...files];
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const file = queue.shift();
      try {
        if (isBuiltFile(await cache.match(file), file)) continue;
        const response = await fetch(file, { cache: "no-cache", signal: AbortSignal.timeout(30000) });
        if (isBuiltFile(response, file)) await cache.put(file, response);
      } catch { /* Optional resources can still be fetched on first use. */ }
    }
  }));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const page = await fetch("./", { cache: "no-store" });
      if (!page.ok) throw new Error("Unavailable shell");
      const html = await page.clone().text();
      const core = html.match(/assets\/index-[\w-]+\.(?:css|js)/g) || [];
      if (!core.some(file => file.endsWith(".js")) || core.some(file => !files.includes(file))) {
        throw new Error("Inconsistent shell");
      }
      await cache.addAll(["./manifest.webmanifest", "./icon-192.png"]);
      await warm(cache);
      // Commit HTML last, so an interrupted install leaves the offline shell usable.
      for (const file of core) {
        if (!isBuiltFile(await cache.match(file), file)) throw new Error("Incomplete shell");
      }
      await cache.put("./", page);
    }),
  );
  self.skipWaiting();
});

// Prune only when the sole tab reports it has loaded this worker's release.
self.addEventListener("message", event => {
  if (event.data?.type !== "shell-ready" || !files.includes(event.data.bundle)) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    if (self.registration.installing || self.registration.waiting) return;
    if (windows.length !== 1 || windows[0].id !== event.source?.id) return;
    await caches.delete(PREVIOUS);
    const cache = await caches.open(CACHE);
    for (const request of await cache.keys()) {
      const url = new URL(request.url);
      const relative = url.href.slice(self.registration.scope.length);
      if (self.registration.installing || self.registration.waiting) return;
      if (relative.startsWith("assets/") && !files.includes(relative)) await cache.delete(request);
    }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("taller-shell-") && key !== CACHE && key !== PREVIOUS).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: network first, the cached shell when there is no connection.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("./", { cacheName: CACHE })),
    );
    return;
  }

  // Built files carry a hash in their name: safe to keep and reuse, once they are what they say they are.
  if (url.pathname.includes("/assets/")) {
    event.respondWith(
      caches.match(request).then((hit) => {
        if (hit && isBuiltFile(hit, url.pathname)) return hit;
        return fetch(request).then((response) => {
          if (isBuiltFile(response, url.pathname)) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          } else if (hit) {
            caches.open(CACHE).then((cache) => cache.delete(request));
          }
          return response;
        });
      }),
    );
  }
});

/* Notices with the app closed (Web Push). The push Worker sends {title, body, url, tag, grouped}.
 * Many notices must not mean many buzzes:
 *  - a notice whose tag is already on screen REPLACES it, silently, and counts ("3 avisos nuevos en …");
 *  - past MAX_VISIBLE different notices on screen, they all fold into one summary. */
const MAX_VISIBLE = 4;
const SUMMARY = "resumen";

/** The page that lists everything: where a grouped notice leads. */
function listUrl(url) {
  try {
    const u = new URL(url, self.registration.scope);
    u.hash = "#/mis-tareas";
    return u.href;
  } catch {
    return "./#/mis-tareas";
  }
}

/** «12 avisos nuevos», in the language the notice came in (the push Worker sends the sentence with each notice). */
function summaryTitle(notice, count) {
  return (notice.summaryTitle || "{n} avisos nuevos").replace("{n}", String(count));
}

function showNotice(notice, count, silent, url) {
  return self.registration.showNotification(notice.title || "Taller", {
    body: notice.body || "",
    tag: notice.tag || undefined,
    // renotify would buzz again on every replacement: only the first notice of a group does.
    renotify: false,
    silent,
    icon: "icon-192.png",
    badge: "icon-192.png",
    data: { url: url || notice.url || "./", count },
  });
}

async function handlePush(notice) {
  let shown = await self.registration.getNotifications();
  // A new daily reminder supersedes the previous one without silencing it as a repeat.
  if (notice.tag?.startsWith("recordatorio-")) {
    shown = shown.filter((n) => {
      if (n.tag === notice.tag || !/^recordatorio(?:-|$)/.test(n.tag)) return true;
      n.close();
      return false;
    });
  }
  const summary = shown.find((n) => n.tag === SUMMARY);
  const same = shown.find((n) => n.tag === notice.tag && n.tag !== SUMMARY);

  // A summary is already up: everything new joins it.
  if (summary) {
    const count = ((summary.data && summary.data.count) || 1) + 1;
    return showNotice({ title: summaryTitle(notice, count), body: notice.title || "", tag: SUMMARY }, count, true, listUrl(notice.url || "./"));
  }

  // The same subtarea (or the same kind of notice) is already up: replace it, quietly.
  if (same) {
    const count = ((same.data && same.data.count) || 1) + 1;
    const grouped = notice.grouped ? notice.grouped.replace("{n}", String(count)) : notice.title;
    const url = notice.tag === "asignaciones" ? listUrl(notice.url || "./") : notice.url;
    return showNotice({ ...notice, title: grouped }, count, true, url);
  }

  // Too many different notices: fold them into one.
  if (shown.length >= MAX_VISIBLE) {
    const total = shown.reduce((sum, n) => sum + ((n.data && n.data.count) || 1), 0) + 1;
    shown.forEach((n) => n.close());
    return showNotice({ title: summaryTitle(notice, total), body: notice.summaryBody || "Toca para ver tus tareas.", tag: SUMMARY }, total, true, listUrl(notice.url || "./"));
  }

  return showNotice(notice, 1, false, notice.url);
}

self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data ? event.data.json() : {};
  } catch {
    notice = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(handlePush(notice));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client) client.navigate(url).catch(() => {});
          return undefined;
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
