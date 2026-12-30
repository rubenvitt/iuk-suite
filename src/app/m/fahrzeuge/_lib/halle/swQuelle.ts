import { ERREICHBAR_PFAD, GESPEICHERT_KOPF, TAFEL_KENNUNG, TAFEL_PFAD } from "./kopie";

/**
 * Service Worker der Hallentafel ohne Anmeldung (IDA-503): Startet der Bildschirm neu, während die App nicht
 * erreichbar ist, zeigte sein Browser sonst eine Fehlerseite und bliebe dort stehen, denn ohne Seite läuft auch
 * kein Takt. Der Worker hält deshalb die letzte fertige Tafel mitsamt ihren Dateien vor.
 *
 * - Zuständig nur für `/hallentafel`. Alles andere, auch die RSC-Abrufe der Tafel, geht unberührt ans Netz.
 * - Gespeichert wird je Adresse in einem eigenen Cache, nach jedem Laden und jedem Probeabruf des Takts
 *   (`HallenSchirm.tsx`). Erst die Dateien, dann die Seite: eine halbe neue Fassung ersetzt nie eine ganze alte.
 * - Die Kopie kommt nur, wenn das Netz keine fertige Tafel liefert. Ein 404, während die App gesund ist, heißt
 *   „Link widerrufen“: dann wird die Kopie gelöscht. Ohne gesunde App kommt ein 404 vom Proxy davor.
 *
 * Als Zeichenkette, damit der Test ihn in einer nachgebauten Umgebung ausführt (Vorbild `qr/_lib/sw-source.ts`).
 */
export const HALLENTAFEL_SW = `
const PFAD = ${JSON.stringify(TAFEL_PFAD)};
const KENNUNG = ${JSON.stringify(TAFEL_KENNUNG)};
const ERREICHBAR = ${JSON.stringify(ERREICHBAR_PFAD)};
const GESPEICHERT = ${JSON.stringify(GESPEICHERT_KOPF)};
const DATEIEN = "/_next/static/";
const GEDULD_MS = 15000;

const cacheName = (adresse) => "hallentafel " + adresse;
const kopieVon = async (adresse) => (await caches.has(cacheName(adresse))) ? (await caches.open(cacheName(adresse))).match(adresse) : undefined;
// Ein ungelesener Body legt die Abrufe des Workers still (Messung: qr/_lib/sw-source.ts).
const verwirf = (antwort) => { if (antwort && antwort.body) antwort.body.cancel().catch(() => {}); };
const nachFrist = (ms) => new Promise((_, nein) => setTimeout(() => nein(new Error("Zeit abgelaufen")), ms));

async function gesund() {
  try {
    const antwort = await Promise.race([fetch(ERREICHBAR, { cache: "no-store" }), nachFrist(GEDULD_MS)]);
    verwirf(antwort);
    return antwort.ok;
  } catch { return false; }
}

// Auch am Backslash trennen: Next schreibt dieselben Pfade maskiert in die eingebetteten Daten.
const imHtml = (html) => html.split(/["'()\\\\]/).filter((teil) => teil.startsWith(DATEIEN));
const imCss = (css, von) => [...css.matchAll(/url\\(["']?([^"')]+)/g)]
  .map((fund) => new URL(fund[1], new URL(von, self.location.origin)))
  .filter((u) => u.origin === self.location.origin && u.pathname.startsWith(DATEIEN))
  .map((u) => u.pathname + u.search);

async function speichere(adresse, html) {
  const cache = await caches.open(cacheName(adresse));
  const noetig = new Set(imHtml(html));
  // Das Set wächst beim Durchlaufen: Schriften stehen erst in den Stylesheets.
  for (const pfad of noetig) {
    let datei = await cache.match(pfad);
    if (!datei) {
      datei = await fetch(pfad);
      // Abgeschnittene Pfade aus den eingebetteten Daten gibt es nicht; jeder andere Fehler bricht ab.
      if (datei.status === 404) { verwirf(datei); continue; }
      if (!datei.ok) { verwirf(datei); throw new Error(pfad + ": " + datei.status); }
      await cache.put(pfad, datei.clone());
    }
    if (/\\.css(\\?|$)/.test(pfad)) for (const weitere of imCss(await datei.text(), pfad)) noetig.add(weitere);
    else verwirf(datei);
  }
  await cache.put(adresse, new Response(html, { headers: { "content-type": "text/html; charset=utf-8", [GESPEICHERT]: String(Date.now()) } }));
  for (const alt of await cache.keys()) {
    const u = new URL(alt.url);
    if (alt.url !== adresse && !noetig.has(u.pathname + u.search)) await cache.delete(alt);
  }
}

// Nacheinander: zwei Läufe zugleich räumten einander die Dateien weg.
let reihe = Promise.resolve();
const merke = (adresse, html) => (reihe = reihe.then(() => speichere(adresse, html)).catch((fehler) => console.warn("[hallentafel] nicht gespeichert:", fehler)));
const vergiss = (adresse) => (reihe = reihe.then(() => caches.delete(cacheName(adresse))).catch(() => {}));

async function seite(event, adresse) {
  const kopie = await kopieVon(adresse);
  let antwort;
  try {
    const netz = fetch(event.request);
    antwort = await (kopie ? Promise.race([netz, nachFrist(GEDULD_MS)]) : netz);
    if (antwort.ok) {
      const html = await (kopie ? Promise.race([antwort.clone().text(), nachFrist(GEDULD_MS)]) : antwort.clone().text());
      if (html.includes(KENNUNG)) {
        event.waitUntil(merke(adresse, html));
        return antwort;
      }
    }
  } catch (fehler) {
    if (!kopie) throw fehler;
    antwort = undefined;
  }
  if (!kopie) return antwort;
  if (antwort && (antwort.status === 404 || antwort.type === "opaqueredirect") && (await gesund())) {
    if (antwort.status === 404) event.waitUntil(vergiss(adresse));
    return antwort;
  }
  verwirf(antwort);
  return kopie;
}

/** Der Probeabruf des Takts bekommt immer die echte Antwort; nebenbei bleibt die Kopie frisch. */
async function probe(event, adresse) {
  const antwort = await fetch(event.request);
  if (antwort.ok) {
    const html = antwort.clone().text();
    event.waitUntil(html.then((text) => (text.includes(KENNUNG) ? merke(adresse, text) : undefined)).catch(() => {}));
  } else if (antwort.status === 404) event.waitUntil(gesund().then((ja) => (ja ? vergiss(adresse) : undefined)));
  return antwort;
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Die Seite, die den Worker anmeldet, lief noch an ihm vorbei: gleich speichern, nicht erst beim nächsten Takt.
  event.waitUntil((async () => {
    for (const fenster of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
      const u = new URL(fenster.url);
      if (u.pathname !== PFAD) continue;
      const adresse = u.origin + u.pathname + u.search;
      const antwort = await fetch(adresse, { cache: "no-store" });
      const html = await antwort.text();
      if (antwort.ok && html.includes(KENNUNG)) await merke(adresse, html);
    }
  })().catch(() => {}));
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const u = new URL(request.url);
  if (u.origin !== self.location.origin) return;
  if (u.pathname.startsWith(DATEIEN)) {
    event.respondWith(caches.match(u.pathname + u.search).then((datei) => datei || fetch(request)));
    return;
  }
  if (u.pathname !== PFAD || request.headers.has("rsc") || u.searchParams.has("_rsc")) return;
  const adresse = u.origin + u.pathname + u.search;
  event.respondWith(request.mode === "navigate" ? seite(event, adresse) : probe(event, adresse));
});
`;
