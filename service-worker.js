
const CACHE_NAME = "tent-house-v4";
const OLD_CACHE = "pandal-mistri-v3";

const BASE = new URL("./", self.location).href;

const FILES = [
  "./",
  "./index.html",
  "./manifest.json",
  "./pwa.js",
  "./icon-192.png",
  "./icon-512.png",
  "./light.html",
  "./jharkila.html",
  "./pandal.html",
  "./old.html",
  "./bakaya.html",
  "./sound.html",
  "./bank.html"
];

// Install: जरूरी फाइलें पहले से सेव करें
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await Promise.allSettled(
        FILES.map(file => cache.add(new URL(file, BASE).href))
      );
    })
  );

  self.skipWaiting();
});

// Activate: पुराने अपने Cache को हटाएँ
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key =>
            key === OLD_CACHE ||
            (key.startsWith("tent-house-") && key !== CACHE_NAME)
          )
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// नेटवर्क से नई फाइल लेकर Cache अपडेट करें
async function updateCache(request) {
  const response = await fetch(request);

  if (response && response.ok && response.type === "basic") {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }

  return response;
}

// Offline पेज
function offlinePage() {
  return new Response(`
    <!DOCTYPE html>
    <html lang="hi">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Offline</title>
      <style>
        body {
          margin:0;
          height:100vh;
          display:flex;
          align-items:center;
          justify-content:center;
          text-align:center;
          font-family:Arial;
          background:#f1f3f6;
        }
        h2 { color:#222; }
      </style>
    </head>
    <body>
      <div>
        <div style="font-size:55px">📡</div>
        <h2>इंटरनेट उपलब्ध नहीं है</h2>
        <p>कृपया इंटरनेट चालू करके दोबारा कोशिश करें।</p>
        <button onclick="location.reload()">दोबारा खोलें</button>
      </div>
    </body>
    </html>
  `, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8"
    }
  });
}

// Fetch: पहले Cache, फिर नेटवर्क
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // दूसरी वेबसाइट की फाइलों में हस्तक्षेप नहीं
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {

    const networkUpdate = updateCache(request).catch(() => null);

    event.waitUntil(networkUpdate.then(() => undefined));

    event.respondWith(
      (async () => {
        const cached = await caches.match(request);

        // सेव पेज तुरंत खोलें
        if (cached) return cached;

        // पहली बार हो तो नेटवर्क से खोलें
        const fresh = await networkUpdate;

        return fresh || offlinePage();
      })()
    );

    return;
  }

  // CSS, JS, JSON, Images आदि
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);

      if (cached) {
        // Cache से तुरंत दिखाएँ और पीछे अपडेट करें
        event.waitUntil(
          updateCache(request).catch(() => undefined)
        );

        return cached;
      }

      try {
        return await updateCache(request);
      } catch {
        return new Response("", { status: 503 });
      }
    })()
  );
});
