import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { devLogin, E2E_PORT } from "./fixtures";
import { LAGERBUCH_ADMIN_GRUPPE, LAGERBUCH_HOST } from "./helpers/lagerbuch";

/**
 * VERWALTUNGSSEITEN OHNE IHR LAYOUT (IDA-505).
 *
 * Meldet eine RSC-Anfrage im `Next-Router-State-Tree` alle Segmente bis zur Seite als vorhanden, rendert Next
 * NUR das Seitensegment (`walk-tree-with-flight-router-state.js`): kein Layout läuft, also auch kein Riegel, der
 * dort steht. Genau diese Anfrage stellt dieser Test, ohne Anmeldung, an jede Verwaltungsseite von Lagerbuch und
 * Dateien. Die Gegenprobe mit Anmeldung belegt, dass die Anfrage die Seite wirklich erreicht; ohne sie wäre alles
 * Übrige auch dann grün, wenn Next das Format des Baums ändert.
 */
const FILES_HOST = "files.localtest.me";

type Baum = [string | (string | null)[], Record<string, Baum>, null, "refetch"?];

/** Der Baum für `segmente` ab der Wurzel, in dem allein die Seite neu angefordert wird. */
function nurSeite(segmente: string[]): Baum {
  let baum: Baum = ["__PAGE__", {}, null, "refetch"];
  for (const s of [...segmente].reverse()) {
    const name = s.match(/^\[(\w+)\]$/)?.[1];
    baum = [name ? [name, "probe", "d", null] : s, { children: baum }, null];
  }
  return ["", { children: baum }, null];
}

async function seitensegment(anfrage: APIRequestContext, host: string, segmente: string[]): Promise<string> {
  const pfad = `/${segmente.filter((s) => !s.startsWith("(")).map((s) => (s.startsWith("[") ? "probe" : s)).join("/")}`;
  const antwort = await anfrage.get(`http://${host}:${E2E_PORT}${pfad}`, {
    headers: { rsc: "1", "next-router-state-tree": encodeURIComponent(JSON.stringify(nurSeite(segmente))) },
  });
  return `${antwort.url()}\n${await antwort.text()}`;
}

function seiten(gruppe: string): string[][] {
  return readdirSync(join("src/app", gruppe), { recursive: true, encoding: "utf8" })
    .filter((p) => /(^|\/)page\.tsx$/.test(p))
    .sort()
    .map((p) => [...gruppe.split("/"), ...p.split("/").slice(0, -1)]);
}

const FLAECHEN = [
  { gruppe: "m/lagerbuch/verwaltung/(arbeit)", host: LAGERBUCH_HOST, mindestens: 35 },
  { gruppe: "m/lagerbuch/verwaltung/(druck)", host: LAGERBUCH_HOST, mindestens: 3 },
  { gruppe: "m/files/(verwaltung)", host: FILES_HOST, mindestens: 5 },
];

for (const { gruppe, host, mindestens } of FLAECHEN) {
  test(`${gruppe}: jede Seite schickt eine anonyme Seitensegment-Anfrage zur Anmeldung`, async ({ request }) => {
    const alle = seiten(gruppe);
    expect(alle.length).toBeGreaterThanOrEqual(mindestens);
    for (const segmente of alle) {
      const inhalt = await seitensegment(request, host, segmente);
      expect.soft(/\/login\?callbackUrl=/.test(inhalt), segmente.join("/")).toBe(true);
    }
  });
}

test("Zugangscodes: angemeldet liefert dieselbe Anfrage die Seite ohne ihre Hülle, anonym und auf fremdem Host nichts", async ({
  page,
  request,
}) => {
  const segmente = ["m", "lagerbuch", "verwaltung", "(arbeit)", "tokens"];
  await devLogin(page, { host: LAGERBUCH_HOST, groups: LAGERBUCH_ADMIN_GRUPPE });
  const angemeldet = await seitensegment(page.request, LAGERBUCH_HOST, segmente);
  const code = angemeldet.match(/"code":"([^"]+)"/)?.[1];
  expect(code, "Gegenprobe: die Anfrage erreicht die Seite").toBeTruthy();
  expect(angemeldet, "Gegenprobe: das Layout läuft nicht mit").not.toContain("sprungziele");

  expect(await seitensegment(request, LAGERBUCH_HOST, segmente)).not.toContain(code);
  expect(await seitensegment(request, "portal.localtest.me", segmente)).not.toContain(code);
});

test("Posteingang: angemeldet erreicht dieselbe Anfrage die Seite, anonym nicht", async ({ page, request }) => {
  const segmente = ["m", "files", "(verwaltung)", "posteingang"];
  await devLogin(page, { host: FILES_HOST, groups: "files-admin" });
  const merkmal = "jetztSekunden";
  expect(await seitensegment(page.request, FILES_HOST, segmente)).toContain(merkmal);
  expect(await seitensegment(request, FILES_HOST, segmente)).not.toContain(merkmal);
});
