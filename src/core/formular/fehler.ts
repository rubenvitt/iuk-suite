import { config, ZodError, type core } from "zod";

/**
 * PRÜFFEHLER DER SUITE (IDA-537): eine Meldung sagt selbst, was fehlt.
 *
 * Bis dahin stand über 60 Formularen „Bitte die markierten Felder prüfen.“, und mehrere davon
 * markierten nichts. Jetzt trägt die Zusammenfassung die Sätze der Felder („Gib das Fach an …“).
 * Damit stimmt sie auch dort, wo ein Formular ein Feld nicht markiert; die Markierung am Feld bleibt
 * trotzdem Pflicht (`docs/design/README.md`, Formulare, Regel 5).
 *
 * Keine Direktive: Server Actions und Client-Inseln lesen diese Datei.
 */
export type FeldFehler = Record<string, string>;

/** Eine Anfrage, die kein Formular so abschickt (alte Seite, fremde Kennung). */
export const SEITE_VERALTET =
  "Das konnte nicht übernommen werden. Bitte lade die Seite neu und versuch es noch einmal.";

/** Die Vorgabe für eine Prüfung ohne eigenen Satz; zod liefert sonst „Invalid input: expected …“. */
export function standardSatz(p: core.$ZodRawIssue): string {
  switch (p.code) {
    case "invalid_type":
      if (p.input === undefined || p.input === null || p.input === "") return "Hier fehlt noch eine Angabe.";
      if (p.expected === "number" || p.expected === "int") return "Hier muss eine Zahl stehen.";
      if (p.expected === "date") return "Das ist kein gültiges Datum.";
      return "Diese Angabe passt hier nicht.";
    case "too_small":
      if (p.origin === "string") {
        return Number(p.minimum) <= 1 ? "Hier fehlt noch eine Angabe." : `Bitte mindestens ${p.minimum} Zeichen eingeben.`;
      }
      if (p.origin === "array" || p.origin === "set") {
        return Number(p.minimum) <= 1 ? "Bitte mindestens einen Eintrag wählen." : `Bitte mindestens ${p.minimum} Einträge wählen.`;
      }
      if (p.origin === "date") return "Das Datum liegt zu früh.";
      return p.inclusive === false
        ? `Die Zahl muss größer als ${zahl(p.minimum)} sein.`
        : `Die Zahl muss mindestens ${zahl(p.minimum)} sein.`;
    case "too_big":
      if (p.origin === "string") return `Der Text ist zu lang. Höchstens ${p.maximum} Zeichen sind möglich.`;
      if (p.origin === "array" || p.origin === "set") return `Das sind zu viele Einträge. Höchstens ${p.maximum} sind möglich.`;
      if (p.origin === "date") return "Das Datum liegt zu spät.";
      return p.inclusive === false
        ? `Die Zahl muss kleiner als ${zahl(p.maximum)} sein.`
        : `Die Zahl darf höchstens ${zahl(p.maximum)} sein.`;
    case "not_multiple_of":
      return "Diese Zahl ist hier nicht möglich.";
    case "invalid_value":
      return "Bitte einen der angebotenen Werte wählen.";
    case "invalid_format":
      if (p.format === "email") return "Das ist keine gültige E-Mail-Adresse.";
      if (p.format === "url") return "Das ist keine gültige Internetadresse.";
      if (p.format === "date" || p.format === "datetime") return "Das ist kein gültiges Datum.";
      return "Diese Angabe hat nicht die erwartete Form.";
    default:
      return "Diese Angabe passt hier nicht.";
  }
}

function zahl(wert: unknown): string {
  return typeof wert === "number" ? wert.toLocaleString("de-DE") : String(wert);
}

/**
 * `customError` und nicht `localeError`: jedes weitere zod-Bündel setzt beim Laden `localeError` auf
 * Englisch zurück. zod hält die Einstellung auf `globalThis`, sie gilt also für jedes Schema, sobald
 * diese Datei geladen ist. Ein eigener Satz am Schema geht weiter vor.
 */
config({ customError: standardSatz });

/** Erster Fehler je Feld; `_` ist ein Fehler, der zu keinem Feld gehört. `null`, wenn es kein Prüffehler ist. */
export function zodFehler(e: unknown): FeldFehler | null {
  if (!(e instanceof ZodError)) return null;
  const karte: FeldFehler = {};
  for (const problem of e.issues) {
    const feld = problem.path.join(".") || "_";
    if (!(feld in karte)) karte[feld] = problem.message;
  }
  return karte;
}

const MEHR_ALS = 3;

/** Die Sätze der Felder als eine Meldung: höchstens drei, jeder nur einmal. */
export function pruefSatz(feldFehler: FeldFehler | null | undefined): string {
  const saetze = [...new Set(Object.values(feldFehler ?? {})
    .map((s) => s.trim()).filter(Boolean)
    .map((s) => (/[.!?…]$/.test(s) ? s : `${s}.`)))];
  if (saetze.length === 0) return SEITE_VERALTET;
  const rest = saetze.length - MEHR_ALS;
  const gezeigt = saetze.slice(0, MEHR_ALS).join(" ");
  return rest > 0 ? `${gezeigt} Dazu ${rest === 1 ? "ein weiterer Punkt" : `${rest} weitere Punkte`}.` : gezeigt;
}

/** Die Antwort einer Server Action auf einen Prüffehler: Satz fürs Formular, Sätze je Feld. */
export function pruefFehler(fehler: unknown): { ok: false; fehler: string; feldFehler?: FeldFehler } {
  const feldFehler = fehler instanceof Error ? zodFehler(fehler) : (fehler as FeldFehler | null | undefined);
  return { ok: false, fehler: pruefSatz(feldFehler), ...(feldFehler ? { feldFehler } : {}) };
}
