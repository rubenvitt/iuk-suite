import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * DER WÄCHTER: kein Upload ohne Virenscan (IDA-494, Vorgabe des Betreibers: „alle Uploads“).
 *
 * Eine Serverdatei, die eine hochgeladene Datei in die Hand nimmt (`ANNAHME`), ruft entweder selbst einen Scan
 * (`SCAN`), oder sie steht in `WEITERGABE` mit den Dateien, die an ihrer Stelle scannen. Ein neuer Weg macht den
 * Test rot: dort `pruefeUpload`/`pruefeFoto` aus `core/av/upload.ts` rufen, bevor die Bytes gelesen oder
 * gespeichert werden. Was der Wächter nicht sieht: ob der Scan vor dem Speichern steht — das prüfen die Tests je Weg.
 */
const ANNAHME = /instanceof (?:File|Blob)\b|\.formData\(\)|_base64\b.*z\.string|\bunterschriftAusDataUrl\(|\bhaengeAn\(|\banhaengen: true|\bappendFile\(/;
const SCAN = /\b(?:pruefeUpload|pruefeFoto|scanneVertrag|scanneLogo|starteAufgabenScanArbeiter|reiheAvEin)\(/;

const M = "src/app/m/";
const WEITERGABE: Record<string, readonly string[]> = {
  // Lesehilfen: geben die Datei an die Route zurück.
  [`${M}fahrzeuge/_lib/technik/zugriff.ts`]: [`${M}fahrzeuge/_lib/technik/fotoEingang.ts`],
  [`${M}wartung/_lib/koerper.ts`]: [`${M}wartung/(geraet)/g/[id]/mangel/senden/route.ts`, `${M}wartung/(geraet)/g/[id]/pruefung/senden/route.ts`],
  [`${M}gemeinschaft/_lib/uploadLesen.ts`]: [`${M}gemeinschaft/(offen)/status/[code]/vertrag/route.ts`, `${M}gemeinschaft/(leitung)/vermietung/vorlage/datei/route.ts`],
  [`${M}gemeinschaft/_lib/vertragUnterschrift.ts`]: [`${M}gemeinschaft/_actions/anfrage.ts`, `${M}gemeinschaft/_actions/vermietung.ts`],
  // Eingänge, die alle durch denselben Vorgang gehen.
  [`${M}wiki/_lib/api/anfrage.ts`]: [`${M}wiki/_lib/vorgaenge.ts`],
  [`${M}wiki/_mcp/werkzeuge.ts`]: [`${M}wiki/_lib/vorgaenge.ts`],
  [`${M}wiki/seiten/[id]/dateien/route.ts`]: [`${M}wiki/_lib/vorgaenge.ts`],
  [`${M}wartung/_mcp/werkzeuge.ts`]: [`${M}wartung/_lib/vorgaenge.ts`],
  // Stücke einer Unterlage: gescannt wird die fertige Datei beim Abschluss.
  [`${M}wartung/_lib/eingang.ts`]: [`${M}wartung/_lib/vorgaenge.ts`],
  [`${M}wartung/(verwaltung)/geraete/[id]/unterlagen/eingang/[eingang]/route.ts`]: [`${M}wartung/_lib/vorgaenge.ts`],
};

const lies = (pfad: string) => readFileSync(pfad, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const serverdateien = (["src/app", "src/core"] as const).flatMap((wurzel) =>
  (readdirSync(wurzel, { recursive: true }) as string[]).map((p) => join(wurzel, p).replaceAll("\\", "/")))
  .filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))
  .filter((p) => !/^\s*["']use client["']/.test(lies(p)));
const annehmende = serverdateien.filter((p) => ANNAHME.test(lies(p)));

describe("Wächter: jeder Upload geht durch den Virenscan", () => {
  it("jede annehmende Serverdatei scannt selbst oder gibt an eine scannende weiter", () => {
    expect(annehmende.filter((p) => !SCAN.test(lies(p)) && !WEITERGABE[p])).toEqual([]);
  });
  it("jede Weitergabe ist noch wahr", () => {
    for (const [von, nach] of Object.entries(WEITERGABE)) {
      expect(annehmende, `${von} nimmt nichts mehr an`).toContain(von);
      for (const ziel of nach) expect(SCAN.test(lies(ziel)), `${ziel} scannt nicht (Weitergabe aus ${von})`).toBe(true);
    }
  });
  it("sieht die bekannten Wege überhaupt", () => {
    expect(annehmende).toEqual(expect.arrayContaining([
      `${M}lagerbuch/helfer/mangel/melden/route.ts`, `${M}radio/admin/(arbeit)/import/hochladen/route.ts`, `${M}helfer/datei/abgleich/route.ts`,
      `${M}aufgaben/a/[id]/nachweis/hochladen/route.ts`, `${M}kommplan/logo/route.ts`,
      `${M}files/api/upload/[fileId]/route.ts`, `${M}files/api/u/[token]/upload/route.ts`,
    ]));
  });
});
