/**
 * Rückgabetyp der Planungs-Actions (`_actions/vorhaben.ts`), Bauart wie `schichtplan/_lib/actionErgebnis.ts`:
 * Rückgabewert statt Wurf, weil Next Fehlertexte aus Server Actions im Produktionsbau durch einen englischen
 * Allgemeinsatz ersetzt. Keine Direktive: Actions und Client-Inseln lesen diese Datei.
 */
export type FeldFehler = Record<string, string>;

export type ActionErgebnis<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { wert: T }))
  | { ok: false; fehler: string; feldFehler?: FeldFehler };

/** Der gemeinsame Nenner für Aufrufer, die nur Erfolg oder Fehlersatz brauchen. */
export type ActionAusgang = { ok: true } | { ok: false; fehler: string; feldFehler?: FeldFehler };

/** Die Prüfung selbst steht für alle Module in `core/formular/fehler.ts` (IDA-537). */
export { pruefFehler, zodFehler } from "@/core/formular/fehler";
