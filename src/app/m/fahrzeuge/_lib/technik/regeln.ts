/**
 * DIE REGELN DER EINSATZBEREITSCHAFT UND DER MELDUNGEN (IDA-490), ohne Datenbank und ohne Uhr. Vertrag:
 * Abschnitt „Regeln“ der Spezifikation. Kein `"use client"` (Falle 6).
 */
import {
  EINSATZ_TEXT_FELD, EINSATZ_WORT, MELDUNG_STATUS_WORT,
  type EinsatzEingabe, type EinsatzStatus, type Einschaetzung, type MeldungEingabe, type MeldungStatus,
} from "./typen";

/** Höchstlänge der Kurzbeschreibung. */
export const KURZ_ZEICHEN = 80;

/** Erste nicht leere Zeile der Beschreibung, auf `max` Zeichen gekürzt (mit „…“). Nicht gespeichert. */
export function kurzText(beschreibung: string, max = KURZ_ZEICHEN): string {
  const zeile = beschreibung.split(/\r?\n/).map((z) => z.trim()).find((z) => z.length > 0) ?? "";
  if (zeile.length <= max) return zeile;
  return `${zeile.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Was eine neue Meldung mit der Einsatzbereitschaft macht (beim Speichern, sofort). `null` = kein Wechsel.
 * - `nicht_einsatzbereit` sperrt; ist das Fahrzeug schon gesperrt, reicht die erste Meldung.
 * - `unklar` macht nur ein einsatzbereites Fahrzeug `ungeklaert`; eine Einschränkung oder Sperre bleibt.
 * - `einsatzbereit` wechselt nichts.
 */
export function einsatzNachMeldung(aktuell: EinsatzStatus, einschaetzung: Einschaetzung): EinsatzStatus | null {
  if (einschaetzung === "nicht_einsatzbereit") return aktuell === "nicht_einsatzbereit" ? null : "nicht_einsatzbereit";
  if (einschaetzung === "unklar") return aktuell === "einsatzbereit" ? "ungeklaert" : null;
  return null;
}

export type EinsatzPruefung =
  | { ok: true; text: string | null }
  | { ok: false; feld: "text" | "name" | "bestaetigt"; fehler: string };

/**
 * Prüft einen Wechsel in der Verwaltung gegen den aktuellen Status. Eingeschränkt verlangt den Einsatzbereich,
 * nicht einsatzbereit die Begründung; einsatzbereit trägt keinen Text. Jede Freigabe aus `nicht_einsatzbereit`
 * (auch nach eingeschränkt oder ungeklärt) verlangt die ausdrückliche Bestätigung.
 */
export function pruefeEinsatzWechsel(aktuell: EinsatzStatus, e: EinsatzEingabe): EinsatzPruefung {
  if (e.name.trim().length === 0) return { ok: false, feld: "name", fehler: "Name fehlt." };
  const feld = EINSATZ_TEXT_FELD[e.status];
  const text = feld ? e.text.trim() || null : null;
  if (feld?.pflicht && !text) return { ok: false, feld: "text", fehler: `${feld.titel} fehlt.` };
  if (aktuell === "nicht_einsatzbereit" && e.status !== "nicht_einsatzbereit" && !e.bestaetigt) {
    return { ok: false, feld: "bestaetigt", fehler: "Bestätige die Freigabe." };
  }
  return { ok: true, text };
}

/** Der Satz im Verlauf einer Meldung, wenn sie die Einsatzbereitschaft gewechselt hat. */
export const einsatzVerlauf = (nach: EinsatzStatus): string => `Einsatzbereitschaft: ${EINSATZ_WORT[nach]}`;

const gross = (s: string): string => s.charAt(0).toLocaleUpperCase("de") + s.slice(1);
export const statusSatz = (s: MeldungStatus): string => `Status: ${gross(MELDUNG_STATUS_WORT[s])}`;

/** `JJJJ-MM-TT` → `TT.MM.JJJJ`, ohne Zeitzone. */
export const tagText = (tag: string): string => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`;

export interface MeldungStand {
  status: MeldungStatus;
  zustaendig: string | null;
  notizen: string | null;
  massnahme: string | null;
  erledigtAm: string | null;
}

export type MeldungPruefung =
  | { ok: true; neu: MeldungStand; saetze: string[] }
  | { ok: false; feld: "massnahme" | "erledigtAm"; fehler: string };

const leerZuNull = (s: string): string | null => (s.trim().length > 0 ? s.trim() : null);

/**
 * Prüft eine Bearbeitung und liefert den neuen Stand samt den Sätzen für den Verlauf — einer je geändertem
 * Feld, keiner, wenn sich nichts ändert. Erledigt verlangt Maßnahme und Datum (nicht nach `heute`); jeder
 * andere Status löscht das Datum, die Maßnahme bleibt stehen.
 */
export function pruefeMeldungAenderung(alt: MeldungStand, e: MeldungEingabe, heute: string): MeldungPruefung {
  const massnahme = leerZuNull(e.massnahme);
  let erledigtAm: string | null = null;
  if (e.status === "erledigt") {
    if (!massnahme) return { ok: false, feld: "massnahme", fehler: "Maßnahme fehlt." };
    if (!e.erledigtAm) return { ok: false, feld: "erledigtAm", fehler: "Datum fehlt." };
    if (e.erledigtAm > heute) return { ok: false, feld: "erledigtAm", fehler: "Das Datum liegt in der Zukunft." };
    erledigtAm = e.erledigtAm;
  }
  const neu: MeldungStand = { status: e.status, zustaendig: leerZuNull(e.zustaendig), notizen: leerZuNull(e.notizen), massnahme, erledigtAm };
  const saetze: string[] = [];
  if (neu.status !== alt.status) saetze.push(statusSatz(neu.status));
  if (neu.zustaendig !== alt.zustaendig) saetze.push(neu.zustaendig ? `Zuständig: ${neu.zustaendig}` : "Zuständig entfernt");
  if (neu.massnahme !== alt.massnahme) saetze.push(neu.massnahme ? `Maßnahme: ${neu.massnahme}` : "Maßnahme entfernt");
  if (neu.erledigtAm !== alt.erledigtAm && neu.erledigtAm) saetze.push(`Erledigt am ${tagText(neu.erledigtAm)}`);
  if (neu.notizen !== alt.notizen) saetze.push(neu.notizen ? "Notizen geändert" : "Notizen entfernt");
  return { ok: true, neu, saetze };
}
