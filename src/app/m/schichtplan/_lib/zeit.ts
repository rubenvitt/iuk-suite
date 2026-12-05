/**
 * Zeiten der Schichtplanung, immer in der Suite-Zone (`core/zeit`, CLAUDE.md „Zeitzone“): Anzeige über
 * `zeitFormat`, Eingabe über Wanduhr-Werte. Die Wanduhr-Umrechnung (`wanduhr`, `ausWanduhr`) und
 * `zeitspanne` liegen seit IDA-418 in `core/zeit`, weil `veranstaltungen` sie mitbenutzt.
 */
import { wanduhr, zeitFormat } from "@/core/zeit";
import { MINUTE, RASTER_MIN } from "./typen";

const UHR = zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TAG = zeitFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
const LANG = zeitFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Stunde des Tages in der Suite-Zone (für die Marken im Raster). */
export const stundeInZone = (ms: number) => wanduhr(ms).stunde;

export const uhrzeit = (ms: number) => UHR.format(ms);
export const kurzTag = (ms: number) => TAG.format(ms);
export const langDatum = (ms: number) => LANG.format(ms);

/**
 * `2027-06-26T14:00+02:00`: Wanduhr der Suite-Zone mit ihrem Versatz, minutengenau. Für das
 * Austauschblatt an Lifeline Hub (IDA-365) — eine Zeit mit Versatz liest es, wie sie ist, ohne
 * Rücksicht auf die Zone des Einsatzes. Die doppelte Herbststunde bleibt so eindeutig.
 */
export function isoMitVersatz(ms: number): string {
  const minute = Math.floor(ms / MINUTE) * MINUTE;
  const w = wanduhr(minute);
  const versatz = Math.round((Date.UTC(w.jahr, w.monat - 1, w.tag, w.stunde, w.minute) - minute) / MINUTE);
  const zwei = (n: number) => String(n).padStart(2, "0");
  const betrag = Math.abs(versatz);
  return `${w.jahr}-${zwei(w.monat)}-${zwei(w.tag)}T${zwei(w.stunde)}:${zwei(w.minute)}${versatz < 0 ? "-" : "+"}${zwei(Math.floor(betrag / 60))}:${zwei(betrag % 60)}`;
}

/** Rundet auf das Raster der Planung (`RASTER_MIN`). */
export function rasten(ms: number, raster = RASTER_MIN): number {
  const schritt = raster * MINUTE;
  return Math.round(ms / schritt) * schritt;
}

/** Eine Dauer, wie man sie sagt: „10 min“, „8 h“, „2 h 30 min“. */
export function stunden(ms: number): string {
  const min = Math.round(ms / MINUTE);
  const h = Math.floor(min / 60);
  const rest = min % 60;
  if (h === 0) return `${rest} min`;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}
