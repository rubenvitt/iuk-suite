/**
 * IST AUF DEM DATENVOLUME NOCH PLATZ? (IDA-508, CWE-770). Alle Module teilen sich `/data`; ist es voll, scheitert
 * jeder Schreibzugriff der Suite. Wege, die ohne persönliches Konto Dateien ablegen, fragen vorher hier und hören
 * auf, solange noch `PLATZ_RESERVE_BYTES` für die Datenbanken frei sind. Lässt sich der Platz nicht messen, gilt er
 * als nicht vorhanden. `DATA_DIR` wird bei jedem Aufruf gelesen (Tests setzen es um). Nur serverseitig.
 */
import { mkdir, statfs } from "node:fs/promises";
import { resolve } from "node:path";

export const PLATZ_RESERVE_BYTES = 512 * 1024 * 1024;

/** Für die Antwort mit Status 507; die Meldung selbst geht auch ohne Foto. */
export const KEIN_PLATZ_FUER_FOTOS = "Für Fotos ist gerade kein Speicherplatz frei. Bitte ohne Foto senden.";

export async function platzFuerDateien(): Promise<boolean> {
  try {
    const wurzel = resolve(process.env.DATA_DIR ?? "./.data");
    await mkdir(wurzel, { recursive: true });
    const v = await statfs(wurzel);
    if (v.bavail * v.bsize >= PLATZ_RESERVE_BYTES) return true;
    console.error("[speicherplatz] Datenvolume fast voll, Fotos werden abgelehnt");
  } catch (fehler) {
    console.error("[speicherplatz] freier Platz nicht messbar, Fotos werden abgelehnt:", fehler);
  }
  return false;
}
