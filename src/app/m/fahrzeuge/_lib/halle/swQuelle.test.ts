import { beforeEach, describe, expect, it, vi } from "vitest";
import { GESPEICHERT_KOPF, TAFEL_KENNUNG } from "./kopie";
import { HALLENTAFEL_SW } from "./swQuelle";

/** Der Worker ist ausgelieferter Text: er läuft hier mit nachgebautem `self`, `caches` und `fetch` (wie in `qr`). */
const URSPRUNG = "https://fahrzeuge.example.org";
const TAFEL = `${URSPRUNG}/hallentafel?k=abc`;
const tafel = (nr: number) => `<link href="/_next/static/s${nr}.css"><script src="/_next/static/c${nr}.js"></script><main ${TAFEL_KENNUNG}>Stand ${nr}</main><script>x("\\"/_next/static/abgeschn")</script>`;

type Antwort = () => Response | Promise<Response>;
let netz: Record<string, Antwort>;
let lager: Map<string, Map<string, Response>>;
let hoerer: Record<string, (e: unknown) => void>;
let fenster: { url: string }[];

const voll = (x: string | { url: string }) => new URL(typeof x === "string" ? x : x.url, URSPRUNG).href;
const ok = (text: string): Antwort => () => new Response(text);
const status = (nr: number): Antwort => () => new Response("Fehler", { status: nr });

function stelleBereit(nr: number) {
  Object.assign(netz, {
    [TAFEL]: ok(tafel(nr)),
    [`${URSPRUNG}/_next/static/c${nr}.js`]: ok(`js${nr}`),
    [`${URSPRUNG}/_next/static/s${nr}.css`]: ok(`@font-face{src:url(media/f${nr}.woff2)}`),
    [`${URSPRUNG}/_next/static/media/f${nr}.woff2`]: ok(`f${nr}`),
    [`${URSPRUNG}/api/health/fahrzeuge`]: ok("{}"),
  });
}
const weg = () => { netz = {}; };

beforeEach(() => {
  netz = {};
  lager = new Map();
  hoerer = {};
  fenster = [];
  const oeffne = (name: string) => {
    if (!lager.has(name)) lager.set(name, new Map());
    const inhalt = lager.get(name)!;
    return {
      match: async (x: string) => inhalt.get(voll(x))?.clone(),
      put: async (x: string, a: Response) => void inhalt.set(voll(x), a),
      keys: async () => [...inhalt.keys()].map((url) => ({ url })),
      delete: async (x: { url: string }) => inhalt.delete(voll(x)),
    };
  };
  const caches = {
    has: async (n: string) => lager.has(n),
    open: async (n: string) => oeffne(n),
    delete: async (n: string) => lager.delete(n),
    match: async (x: string) => [...lager.values()].map((m) => m.get(voll(x))).find(Boolean)?.clone(),
  };
  const fetch = async (x: string | { url: string }) => {
    const antwort = netz[voll(x)];
    if (antwort) return antwort();
    if (Object.keys(netz).length === 0) throw new TypeError("Failed to fetch");
    return new Response("nicht da", { status: 404 });
  };
  const self = {
    location: { origin: URSPRUNG },
    clients: { matchAll: async () => fenster, claim: async () => {} },
    skipWaiting: () => {},
    addEventListener: (art: string, f: (e: unknown) => void) => { hoerer[art] = f; },
  };
  new Function("self", "caches", "fetch", "console", HALLENTAFEL_SW)(self, caches, fetch, { warn: () => {} });
});

/** Schickt eine Anfrage durch den Worker und wartet auch, was er nebenbei tut; `null` = er fasst sie nicht an. */
async function frage(adresse: string, { mode = "navigate", kopf = {} }: { mode?: string; kopf?: Record<string, string> } = {}): Promise<Response | null> {
  let antwort: Promise<Response> | null = null;
  const nebenbei: Promise<unknown>[] = [];
  hoerer.fetch!({
    request: { method: "GET", url: voll(adresse), mode, headers: new Headers(kopf) },
    respondWith: (p: Promise<Response>) => { antwort = p; },
    waitUntil: (p: Promise<unknown>) => { nebenbei.push(p); },
  });
  if (!antwort) return null;
  const fertig = await (antwort as Promise<Response>);
  for (let i = 0; i < nebenbei.length; i++) await nebenbei[i];
  return fertig;
}

describe("Service Worker der Hallentafel (IDA-503)", () => {
  it("ohne App kommt die letzte Tafel mit Skript, Stylesheet und Schrift", async () => {
    stelleBereit(1);
    await frage(TAFEL);
    weg();
    const antwort = (await frage(TAFEL))!;
    expect(await antwort.text()).toContain("Stand 1");
    expect(Number(antwort.headers.get(GESPEICHERT_KOPF))).toBeGreaterThan(0);
    for (const pfad of ["c1.js", "s1.css", "media/f1.woff2"]) expect((await frage(`/_next/static/${pfad}`, { mode: "no-cors" }))!.status).toBe(200);
  });

  it("speichert schon beim Anmelden, die Seite selbst lief noch am Worker vorbei", async () => {
    stelleBereit(1);
    fenster = [{ url: TAFEL }, { url: `${URSPRUNG}/tafel` }];
    let fertig: Promise<unknown> | undefined;
    hoerer.install!({ waitUntil: (p: Promise<unknown>) => { fertig = p; } });
    await fertig;
    expect([...lager.keys()]).toEqual([`hallentafel ${TAFEL}`]);
  });

  it.each<[string, Antwort]>([["502 vom Proxy", status(502)], ["404 vom Proxy", status(404)], ["Wartungsseite mit Status 200", ok("Wartung")]])("%s statt der App: die Kopie", async (_, a) => {
    stelleBereit(1);
    await frage(TAFEL);
    netz = { [TAFEL]: a, [`${URSPRUNG}/api/health/fahrzeuge`]: status(502) };
    expect(await (await frage(TAFEL))!.text()).toContain("Stand 1");
    expect(lager.size).toBe(1);
  });

  it("die App hängt: nach der Frist die Kopie", async () => {
    stelleBereit(1);
    await frage(TAFEL);
    vi.useFakeTimers();
    try {
      netz = { [TAFEL]: () => new Promise(() => {}) };
      const antwort = frage(TAFEL);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await (await antwort)!.text()).toContain("Stand 1");
    } finally { vi.useRealTimers(); }
  });

  it.each(["navigate", "cors"])("Link widerrufen (404 bei gesunder App, %s): die echte Antwort, und die Kopie ist weg", async (mode) => {
    stelleBereit(1);
    await frage(TAFEL);
    netz[TAFEL] = status(404);
    expect((await frage(TAFEL, { mode }))!.status).toBe(404);
    expect(lager.size).toBe(0);
  });

  it("der Probeabruf frischt die Kopie auf und räumt alte Dateien weg, bekommt aber nie die Kopie", async () => {
    stelleBereit(1);
    await frage(TAFEL);
    stelleBereit(2);
    expect(await (await frage(TAFEL, { mode: "cors" }))!.text()).toContain("Stand 2");
    expect([...lager.get(`hallentafel ${TAFEL}`)!.keys()].sort()).toEqual([`${URSPRUNG}/_next/static/c2.js`, `${URSPRUNG}/_next/static/media/f2.woff2`, `${URSPRUNG}/_next/static/s2.css`, TAFEL].sort());
    weg();
    await expect(frage(TAFEL, { mode: "cors" })).rejects.toThrow();
    expect(await (await frage(TAFEL))!.text()).toContain("Stand 2");
  });

  it("fehlt von der neuen Fassung eine Datei, bleibt die alte Kopie ganz", async () => {
    stelleBereit(1);
    await frage(TAFEL);
    stelleBereit(2);
    netz[`${URSPRUNG}/_next/static/c2.js`] = status(503);
    await frage(TAFEL);
    weg();
    expect(await (await frage(TAFEL))!.text()).toContain("Stand 1");
    expect((await frage("/_next/static/c1.js", { mode: "no-cors" }))!.status).toBe(200);
  });

  it("die Kopie eines Links gilt nicht für einen anderen", async () => {
    stelleBereit(1);
    await frage(TAFEL);
    weg();
    await expect(frage(`${URSPRUNG}/hallentafel?k=xyz`)).rejects.toThrow();
  });

  it("lässt RSC-Abrufe, andere Seiten und Schnittstellen in Ruhe", async () => {
    stelleBereit(1);
    expect(await frage(TAFEL, { mode: "cors", kopf: { rsc: "1" } })).toBeNull();
    expect(await frage(`${TAFEL}&_rsc=1`, { mode: "cors" })).toBeNull();
    expect(await frage("/tafel")).toBeNull();
    expect(await frage("/api/health/fahrzeuge", { mode: "cors" })).toBeNull();
  });
});
