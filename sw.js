'use strict';

// Service worker: makes the app installable and usable offline.
//
// A page opens fresh from the server when it answers within WAIT (so
// updates show at once), else from the saved copy; each opening then
// refreshes the saved copy in the background. The page's files come from
// the same place as the page, so one opening never mixes versions: a page
// opened from a saved copy keeps that copy for its files, and a copy saved
// meanwhile is for the next opening.
// Each saved copy is its own cache, marked WHOLE once every file is in it;
// older copies are dropped only then.

const COPY = 'frettle-';   // a copy's cache name: COPY + the time it was made
const WHOLE = 'saved-copy-whole';
const WAIT = 3000;   // ms the server has to answer before the saved copy is used
const FILES = [
  './',
  'index.html',
  'styles.css',
  'music.js',
  'state.js',
  'takes.js',
  'sound.js',
  'app.js',
  'accidentals.woff2',
  'manifest.json',
  'favicon.svg',
  'favicon.ico',
  'icon-192.png',
  'icon-512.png',
  'LICENSES.md',
];

const made = (name) => (/^frettle-\d+$/.test(name) ? Number(name.slice(COPY.length)) : -1);   // -1: not a copy (an older version's cache)
// a query does not make another file ("?instrument=guitar" is the same page)
const address = (url) => { const u = new URL(url, self.registration.scope); u.search = ''; u.hash = ''; return u.href; };

// every file fresh from the server (revalidated past the HTTP cache), or none
async function fetchAll() {
  const responses = await Promise.all(FILES.map((file) => fetch(new Request(file, { cache: 'no-cache' }))));
  if (responses.some((response) => !response.ok)) throw new Error('incomplete');
  return responses;
}
async function saveAll(responses, drop = true) {
  const name = COPY + Date.now();
  const cache = await caches.open(name);
  await Promise.all(FILES.map((file, i) => cache.put(file, responses[i])));
  await cache.put(WHOLE, new Response(''));
  if (drop) await dropBefore(name);
}
async function savedCopy() {
  const names = (await caches.keys()).filter((name) => made(name) >= 0).sort((a, b) => made(b) - made(a));
  for (const name of names) {
    const cache = await caches.open(name);
    if (await cache.match(WHOLE)) return { name, cache };
  }
  return null;
}
// keeps any newer copy still being saved
async function dropBefore(keep) {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name !== keep && made(name) < made(keep)).map((name) => caches.delete(name)));
}

self.addEventListener('install', (event) => {
  // Older copies stay: the running version may still be serving one. Take
  // over only after a page that version may be opening (this update was
  // found as it opened, within WAIT) has fetched its files from its copy.
  const settled = new Promise((resolve) => { setTimeout(resolve, WAIT + 2000); });
  event.waitUntil(fetchAll().then((responses) => saveAll(responses, false)).then(() => settled).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    savedCopy()
      .then((copy) => copy && dropBefore(copy.name))
      .then(() => self.clients.claim())
  );
});

let refreshing = null;
function refresh() {
  if (!refreshing) refreshing = fetchAll().then(saveAll).catch(() => {}).finally(() => { refreshing = null; });
  return refreshing;
}

// The newest whole copy, every file read: Map address → { body, init }, or
// null. Copies never change, only get dropped once a newer one is whole:
// if one is dropped while being read, read the newer one.
async function readCopy() {
  for (let tries = 0; tries < 3; tries++) {
    try {
      const copy = await savedCopy();
      if (!copy) return null;
      const files = new Map();
      for (const file of FILES) {
        const response = await copy.cache.match(file);
        if (!response) throw new Error('dropped');
        files.set(address(file), { body: await response.blob(), init: { status: response.status, statusText: response.statusText, headers: response.headers } });
      }
      return files;
    } catch {
    }
  }
  return null;
}
const answer = (kept) => new Response(kept.body, kept.init);

// client id of each page opened from a saved copy → that copy, for its files
const opened = new Map();
const OPENED_MAX = 5;

async function openPage(event, reading) {
  const { request } = event;
  const fresh = fetch(request);
  const files = await reading;
  const page = files && (files.get(address(request.url)) || files.get(address('index.html')));
  if (!page) return fresh;   // nothing saved yet: wait for the server
  const late = new Promise((resolve) => { setTimeout(() => resolve(null), WAIT); });
  const got = await Promise.race([fresh.then((response) => (response.ok ? response : null), () => null), late]);
  if (got) return got;
  if (event.resultingClientId) {
    opened.set(event.resultingClientId, files);
    if (opened.size > OPENED_MAX) opened.delete(opened.keys().next().value);   // the oldest entry: that page has long loaded
  }
  return answer(page);
}

const saved = async (request) => {
  const copy = await savedCopy();
  return copy ? copy.cache.match(request, { ignoreSearch: true }) : undefined;
};

async function pageFile(event) {
  const { request } = event;
  const files = opened.get(event.clientId);
  const kept = files && files.get(address(request.url));
  if (kept) return answer(kept);
  try {
    const response = await fetch(request);
    if (response.ok || !(await saved(request))) return response;
  } catch (error) {
    if (!(await saved(request))) throw error;
  }
  return saved(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    const reading = readCopy();   // read before refresh() saves a newer copy
    event.respondWith(openPage(event, reading));
    event.waitUntil(reading.then(refresh));
  } else {
    event.respondWith(pageFile(event));
  }
});
