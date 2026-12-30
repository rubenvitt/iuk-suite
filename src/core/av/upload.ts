/**
 * JEDER UPLOAD GEHT DURCH CLAMAV, BEVOR DIE SUITE IHN SPEICHERT ODER EINLIEST (IDA-494).
 *
 * Synchron im Hochladen, prozessweit nur wenige zugleich (`scanPlatz.ts`, IDA-508).
 * clamd liest eine Wegwerfdatei per `zSCAN` (`scanner.ts`), die im
 * `finally` wieder verschwindet. Fail-closed: nur `clean` gibt frei. Geprüft werden immer die Bytes, die ankamen,
 * auch wenn `sharp` ein Foto danach neu schreibt: der Scan steht VOR dem Dekoder.
 *
 * Die Wegwerfdatei liegt unter `DATA_DIR/kommplan-scan/<modul>`, dem Volume `kommplan_scan` (`compose.yaml`), das
 * clamd lesend sieht. `suite_data` mit den Datenbanken sieht es bewusst nicht; eine Datei, die schon dort liegt
 * (`{ pfad }`), wird deshalb kopiert.
 *
 * Eine Konfiguration für alle Aufrufer: `UPLOAD_AV_HOST/PORT/TIMEOUT_MS`. Ältere Wege haben eigene Variablen
 * (`files`, `aufgaben`, `kommplan`, `gemeinschaft`). Dass kein neuer Weg die Prüfung vergisst, hält
 * `uploadWaechter.test.ts`. Nur serverseitig.
 */
import { randomUUID } from "node:crypto";
import { chmod, copyFile, mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { hatBildkopf } from "./bildkopf";
import { gibScanPlatzFrei, nimmScanPlatz, SCAN_WARTEN_MAX_MS } from "./scanPlatz";
import { scanne, type AvErgebnis, type AvKonfig } from "./scanner";

// 90 s: ein PDF von 8 MB braucht auf dem Server schon um die 20 s, und Cloudflare wartet höchstens 100 s auf die Antwort.
const VORGABE = { host: "clamav", port: 3310, timeoutMs: 90_000 } as const;
type Env = Record<string, string | undefined>;

/** Ganz im Speicher oder schon auf der Platte (große Dateien). */
export type UploadQuelle = Uint8Array | { pfad: string };
export type UploadModul = "einsatzbuch" | "fahrzeuge" | "helfer" | "lagerbuch" | "radio" | "wartung" | "wiki";

function ganzzahl(roh: string | undefined, vorgabe: number): number {
  const t = roh?.trim() ?? "";
  return /^[+-]?\d+$/.test(t) ? Number(t) : vorgabe; // eine unbrauchbare Zahl fängt `scanne` fail-closed ab
}

export function uploadAvKonfig(env: Env = process.env): AvKonfig {
  return {
    host: env.UPLOAD_AV_HOST?.trim() || VORGABE.host,
    port: ganzzahl(env.UPLOAD_AV_PORT, VORGABE.port),
    timeoutMs: ganzzahl(env.UPLOAD_AV_TIMEOUT_MS, VORGABE.timeoutMs),
  };
}

/** Absolut: clamd hat ein anderes Arbeitsverzeichnis als der Node-Prozess. */
export function uploadScanWurzel(modul: UploadModul, env: Env = process.env): string {
  return resolve(env.DATA_DIR ?? "./.data", "kommplan-scan", modul);
}

/**
 * Wirft nie: jeder Fehler ist `{ art: "error" }`. Null Bytes gehen ohne Scan durch: clamd antwortet darauf
 * „Empty file“ statt „OK“, und der Aufrufer hat für eine leere Datei seinen eigenen Satz.
 */
export async function scanneUpload(quelle: UploadQuelle, modul: UploadModul, konfig: AvKonfig = uploadAvKonfig()): Promise<AvErgebnis> {
  if (quelle instanceof Uint8Array && quelle.byteLength === 0) return { art: "clean" };
  const ordner = uploadScanWurzel(modul);
  const pfad = join(ordner, randomUUID()); // nie aus dem Dateinamen: der ist Eingabe, kein Pfad
  let r: AvErgebnis;
  // Erst der Platz, dann die Wegwerfdatei: wer wartet, belegt kein Scan-Volume. Die Wartezeit geht von der Zeitgrenze ab.
  const start = Date.now();
  if (!(await nimmScanPlatz(Math.min(SCAN_WARTEN_MAX_MS, konfig.timeoutMs)))) {
    console.error(`[${modul}][upload-scan] Prüfung nicht möglich: zu viele Prüfungen gleichzeitig`);
    return { art: "error", grund: "zu viele Prüfungen gleichzeitig" };
  }
  const gewartet = Date.now() - start;
  try {
    await mkdir(ordner, { recursive: true, mode: 0o750 });
    if (quelle instanceof Uint8Array) await writeFile(pfad, quelle, { mode: 0o640, flag: "wx" });
    else {
      await copyFile(quelle.pfad, pfad);
      await chmod(pfad, 0o640); // clamd liest über die gemeinsame Gruppe
    }
    r = await scanne(pfad, gewartet > 0 ? { ...konfig, timeoutMs: Math.max(1, konfig.timeoutMs - gewartet) } : konfig);
  } catch (fehler) {
    r = { art: "error", grund: fehler instanceof Error ? fehler.message : String(fehler) };
  } finally {
    await unlink(pfad).catch(() => {});
    gibScanPlatzFrei();
  }
  // Ins Log, sonst erführe der Betrieb weder von einem Fund noch von einem dauerhaft fehlenden Scanner.
  if (r.art === "infected") console.error(`[${modul}][upload-scan] Fund: ${r.signatur}`);
  if (r.art === "error") console.error(`[${modul}][upload-scan] Prüfung nicht möglich: ${r.grund}`);
  return r;
}

export interface UploadAblehnung {
  grund: "fund" | "scanner" | "format";
  status: 400 | 422 | 503;
  fehler: string;
}

/**
 * clamd meldet mit `AlertExceedsMax` auch das Überschreiten seiner Grenzen (Größe, Verschachtelung, Zeit) als Fund.
 * Freigegeben wird so eine Datei nicht, „Schadsoftware gefunden“ wäre aber falsch.
 */
const GRENZE = /^Heuristics\.Limits\.Exceeded/;

function ablehnung(r: AvErgebnis, foto: boolean): UploadAblehnung | null {
  if (r.art === "clean") return null;
  if (r.art === "infected") {
    const was = foto ? "Das Foto" : "Die Datei";
    return {
      grund: "fund", status: 422,
      fehler: GRENZE.test(r.signatur)
        ? `${was} lässt sich nicht vollständig auf Schadsoftware prüfen und wurde nicht gespeichert.`
        : `${was} enthält Schadsoftware und wurde nicht gespeichert.`,
    };
  }
  return {
    grund: "scanner", status: 503,
    fehler: foto
      ? "Die Virenprüfung ist gerade nicht möglich. Bitte ohne Foto senden oder es später noch einmal versuchen."
      : "Die Virenprüfung ist gerade nicht möglich. Bitte später noch einmal versuchen.",
  };
}

/** Prüft eine Datei. `null` gibt frei; sonst Status und Satz für die Antwort, und nichts wird gespeichert. */
export async function pruefeUpload(quelle: UploadQuelle, modul: UploadModul, optionen: { timeoutMs?: number } = {}): Promise<UploadAblehnung | null> {
  const konfig = uploadAvKonfig();
  return ablehnung(await scanneUpload(quelle, modul, { ...konfig, timeoutMs: optionen.timeoutMs ?? konfig.timeoutMs }), false);
}

/**
 * Wie `pruefeUpload`, für ein Foto an einer Meldung: die geht auch ohne Foto, und der Satz sagt das. Was nicht wie ein
 * Bild beginnt, wird ohne Scan abgelehnt; null Bytes ebenso.
 */
export async function pruefeFoto(bytes: Uint8Array, modul: UploadModul): Promise<UploadAblehnung | null> {
  if (!hatBildkopf(bytes)) return { grund: "format", status: 400, fehler: "Ein Foto ließ sich nicht lesen. Bitte ein anderes wählen." };
  return ablehnung(await scanneUpload(bytes, modul), true);
}
