/*
 * RESTLab Service Worker — браузерішілік «REST API сервері».
 * Барлық /api/* сұраныстарын қосымша желіге шықпайды-ақ қабылдап,
 * нақты HTTP мәртебе кодтарымен (200/201/204/400/404/409/422/405) жауап береді.
 *
 * Сұраныс таңбасы (header) арқылы нұсқаны таңдауға болады:
 *   x-api-version: v1.0 | v1.1 (әдепкі)
 */
importScripts('api.js');

var apiCache = {};

function getApi(version) {
  if (version !== 'v1.0' && version !== 'v1.1') version = 'v1.1';
  if (!apiCache[version]) apiCache[version] = self.RESTLab.createApi(version);
  return apiCache[version];
}

// Бірінші жүктеуден кейін-ақ ашық беттерді басқаруды алу (өйткені бет
// SW тіркелгенге дейін жүктелген болуы мүмкін)
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/api/')) return;
  event.respondWith(handleApiRequest(event.request, url));
});

async function handleApiRequest(request, url) {
  var version = request.headers.get('x-api-version');
  var api = getApi(version);

  // POST/PUT денесін оқу: бос → null, бұзған JSON → undefined ( sentinel )
  var body = null;
  if (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH') {
    var text = await request.text();
    if (text && text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch (e) {
        body = undefined;
      }
    }
  }

  // Нақты желідегідей кідіріс (латенттілікті өлшеу үшін)
  var delay = 40 + Math.round(Math.random() * 110);
  await new Promise(function (r) { setTimeout(r, delay); });

  var result;
  if (body === undefined) {
    result = { status: 400, body: { error: 'Invalid JSON in request body' } };
  } else {
    result = api.handle(request.method, url.pathname, url.searchParams, body);
  }

  var headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'x-api-version': api.version,
    'server': 'RESTLab-ServiceWorker/1.0'
  };
  try {
    if (self.crypto && self.crypto.randomUUID) {
      headers['x-request-id'] = self.crypto.randomUUID();
    }
  } catch (e) { /* қажет емес */ }

  if (result.status === 204) {
    return new Response(null, { status: 204, statusText: 'No Content', headers: headers });
  }
  return new Response(JSON.stringify(result.body, null, 2), {
    status: result.status,
    headers: headers
  });
}
