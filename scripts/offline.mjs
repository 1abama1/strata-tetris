import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { URL, fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../dist/", import.meta.url));
const files = (
  await readdir(directory, { recursive: true, withFileTypes: true })
)
  .filter((entry) => entry.isFile() && entry.name !== "sw.js")
  .map((entry) =>
    join(entry.parentPath, entry.name)
      .slice(directory.length)
      .replaceAll("\\", "/"),
  )
  .sort();
const hash = createHash("sha256");
for (const file of files)
  hash.update(file).update(await readFile(join(directory, file)));
const version = hash.digest("hex").slice(0, 16);

await writeFile(
  join(directory, "sw.js"),
  `
const prefix = 'strata:' + self.registration.scope + ':';
const cacheName = prefix + ${JSON.stringify(version)};
const files = ${JSON.stringify(files.map((file) => "./" + file))};
const index = new URL('index.html', self.registration.scope).href;
const assets = new Set(files.map((file) => new URL(file, self.registration.scope).href));
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll(files.map((file) => new Request(file, { cache: 'reload' })))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(prefix) && key !== cacheName)
      .map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    const relative = url.pathname.slice(new URL(self.registration.scope).pathname.length);
    if (relative && relative !== 'index.html') return;
    event.respondWith(caches.open(cacheName).then((cache) => cache.match(index)).then((entry) => entry || fetch(request)));
  } else if (assets.has(url.href)) {
    // Static assets share a canonical response across navigation and CORS request modes.
    event.respondWith(caches.open(cacheName)
      .then((cache) => cache.match(url.href, { ignoreVary: true }))
      .then((entry) => entry || fetch(request)));
  }
});
`.trimStart(),
);
