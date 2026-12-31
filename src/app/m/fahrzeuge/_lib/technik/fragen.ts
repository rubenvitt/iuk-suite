/**
 * WAS „MANGEL MELDEN“ JE PUNKT FRAGT (IDA-534). Die Fragen passen zum gewählten Punkt: Wer „Springt nicht an“
 * wählt, muss nicht sagen, wo am Fahrzeug, und wer „Hupe“ wählt, nicht, was kaputt ist. Was der Punkt schon sagt
 * (`satz`), steht als Beschreibung in der Meldung, wenn das Textfeld leer bleibt; dann ist es freiwillig.
 * Schlüssel aus `katalog.ts`; `fragen.test.ts` verlangt einen Eintrag je Punkt. Kein `"use client"` (Falle 6).
 */
import type { Einschaetzung } from "./typen";

export interface Lage {
  frage: string;
  /** `satz`: die Beschreibung bei leerem Textfeld, wenn die Antwort sie ändert. */
  optionen: readonly { wert: Einschaetzung; text: string; satz?: string }[];
}

export interface Fragen {
  /** Die Frage über dem Textfeld. */
  was: string;
  /** Beschreibung bei leerem Textfeld; fehlt sie, ist das Textfeld Pflicht. */
  satz?: string;
  /** Welche Stelle; mit `optionen` zum Antippen, sonst als Textfeld. Fehlt es, wird nicht gefragt. */
  wo?: { frage: string; optionen?: readonly string[] };
  /** Was der Mangel für das Fahrzeug heißt: eine Frage, oder die Antwort steht fest. */
  lage: Lage | Einschaetzung;
}

const JA_NEIN = [{ wert: "einsatzbereit", text: "Ja" }, { wert: "unklar", text: "Unklar" }, { wert: "nicht_einsatzbereit", text: "Nein" }] as const;
const FAHREN: Lage = { frage: "Kann das Fahrzeug fahren?", optionen: JA_NEIN };
/** Für alles, womit das Fahrzeug fährt, aber vielleicht nicht in den Einsatz kann. */
const EINSATZ: Lage = { frage: "Ist das Fahrzeug trotzdem einsatzbereit?", optionen: JA_NEIN };

const ECKEN = ["Vorne links", "Vorne rechts", "Hinten links", "Hinten rechts"];
const SEITEN = ["Vorne", "Hinten", "Links", "Rechts"];
const LINKS_RECHTS = ["Links", "Rechts"];
const VORNE_HINTEN = ["Vorne", "Hinten"];
const WELCHE_SEITE = "Auf welcher Seite?";
/** Zum Freilassen: der Mangel steht schon fest (`satz`). */
const AUFFAELLIG = "Was fällt sonst noch auf?";

/** Ein freier Eintrag ohne Punkt. */
export const FRAGEN_FREI: Fragen = { was: "Was ist kaputt?", wo: { frage: "Wo am Fahrzeug?" }, lage: FAHREN };

export const FRAGEN: Readonly<Record<string, Fragen>> = {
  tank: { was: "Was ist mit dem Tank?", lage: FAHREN },
  ladezustand: { was: "Was ist mit dem Akku oder dem Laden?", lage: FAHREN },
  adblue: { was: "Was steht in der Anzeige?", lage: FAHREN },

  rundgang: { was: "Was ist beschädigt?", wo: { frage: WELCHE_SEITE, optionen: SEITEN }, lage: FAHREN },
  scheiben: { was: "Was ist mit der Scheibe?", wo: { frage: "Welche Scheibe?", optionen: SEITEN }, lage: FAHREN },
  kennzeichen: { was: "Was ist mit dem Kennzeichen?", wo: { frage: "Welches Kennzeichen?", optionen: VORNE_HINTEN }, lage: FAHREN },

  tueren: { was: "Was klemmt oder ist kaputt?", wo: { frage: "Welche Tür oder Klappe?" }, lage: FAHREN },
  trittstufen: { was: "Was ist mit der Trittstufe?", wo: { frage: "Welche Trittstufe?" }, lage: EINSATZ },
  aufbau: { was: "Was ist lose?", lage: FAHREN },

  reifen: { was: "Was ist mit dem Reifen?", wo: { frage: "Welcher Reifen?", optionen: ECKEN }, lage: FAHREN },
  reifendruck: { was: AUFFAELLIG, satz: "Reifendruck stimmt nicht", wo: { frage: "Welcher Reifen?", optionen: ECKEN }, lage: FAHREN },
  raeder: { was: "Was ist mit dem Rad?", wo: { frage: "Welches Rad?", optionen: ECKEN }, lage: FAHREN },

  motoroel: { was: "Was ist mit dem Motoröl?", lage: FAHREN },
  kuehlmittel: { was: "Was ist mit dem Kühlmittel?", lage: FAHREN },
  waschwasser: { was: AUFFAELLIG, satz: "Scheibenwaschflüssigkeit fehlt", lage: "einsatzbereit" },
  dichtheit: { was: "Was tropft?", wo: { frage: "Wo tropft es?" }, lage: FAHREN },

  fahrlicht: { was: AUFFAELLIG, satz: "Fahrlicht defekt", wo: { frage: WELCHE_SEITE, optionen: LINKS_RECHTS }, lage: FAHREN },
  bremslicht: { was: AUFFAELLIG, satz: "Bremslicht defekt", wo: { frage: "Welches Bremslicht?", optionen: ["Links", "Mitte", "Rechts"] }, lage: FAHREN },
  blinker: { was: AUFFAELLIG, satz: "Blinker defekt", wo: { frage: "Welcher Blinker?", optionen: ECKEN }, lage: FAHREN },
  rueckfahrlicht: { was: AUFFAELLIG, satz: "Rückfahrlicht defekt", wo: { frage: WELCHE_SEITE, optionen: LINKS_RECHTS }, lage: FAHREN },
  kennzeichenlicht: { was: AUFFAELLIG, satz: "Kennzeichenlicht defekt", lage: FAHREN },
  ruecklicht: { was: AUFFAELLIG, satz: "Rücklicht defekt", wo: { frage: WELCHE_SEITE, optionen: LINKS_RECHTS }, lage: FAHREN },
  stecker: { was: "Was ist mit Stecker oder Kabel?", lage: FAHREN },
  umfeldlicht: { was: AUFFAELLIG, satz: "Umfeldlicht defekt", wo: { frage: "Welche Leuchte?" }, lage: EINSATZ },

  optisch: { was: AUFFAELLIG, satz: "Blaulicht oder Frontblitzer defekt", wo: { frage: "Welche Leuchte?" }, lage: EINSATZ },
  akustisch: { was: AUFFAELLIG, satz: "Martinshorn defekt", lage: EINSATZ },
  bedienteil: { was: "Was geht am Bedienteil nicht?", lage: EINSATZ },

  wischer: { was: AUFFAELLIG, satz: "Scheibenwischer defekt", wo: { frage: "Welcher Wischer?", optionen: VORNE_HINTEN }, lage: FAHREN },
  waschanlage: { was: AUFFAELLIG, satz: "Waschanlage defekt", wo: { frage: "Welche Scheibe?", optionen: VORNE_HINTEN }, lage: FAHREN },
  spiegel: { was: "Was ist mit dem Spiegel?", wo: { frage: "Welcher Spiegel?", optionen: ["Links", "Innen", "Rechts"] }, lage: FAHREN },
  kamera: { was: AUFFAELLIG, satz: "Kamera defekt", lage: EINSATZ },
  freiesicht: { was: "Was verdeckt die Sicht?", lage: FAHREN },

  start: {
    was: "Was passiert beim Starten?", satz: "Springt nicht an",
    lage: {
      frage: "Springt es noch an?",
      optionen: [{ wert: "unklar", text: "Manchmal", satz: "Springt nur manchmal an" }, { wert: "nicht_einsatzbereit", text: "Gar nicht", satz: "Springt nicht an" }],
    },
  },
  warnanzeigen: { was: "Welche Leuchte oder Meldung?", lage: FAHREN },
  geraeusche: { was: "Wie klingt es, und wann?", wo: { frage: "Woher kommt es?" }, lage: FAHREN },
  hupe: { was: AUFFAELLIG, satz: "Hupe defekt", lage: FAHREN },
  gurte: { was: "Was ist mit dem Gurt?", wo: { frage: "An welchem Platz?" }, lage: FAHREN },
  sitze: { was: "Was ist mit dem Sitz?", wo: { frage: "Welcher Sitz?" }, lage: FAHREN },

  betriebsbremse: { was: "Was fällt beim Bremsen auf?", lage: FAHREN },
  feststellbremse: { was: "Was ist mit der Feststellbremse?", lage: FAHREN },
  lenkung: { was: "Was fällt beim Lenken auf?", lage: FAHREN },
  kupplung: { was: "Was ist mit Zugöse, Abreißseil oder Stützrad?", lage: FAHREN },

  ladebordwand: { was: "Was geht an der Ladebordwand nicht?", lage: EINSATZ },
  rampe: { was: "Was geht an der Rampe nicht?", lage: EINSATZ },
  etrittstufe: { was: "Was geht an der Trittstufe nicht?", lage: EINSATZ },
  ahk: { was: "Was ist mit der Anhängerkupplung?", lage: EINSATZ },
  landstrom: { was: "Was geht am Stromanschluss nicht?", lage: EINSATZ },
};

export const fragenFuer = (punkt: string | null): Fragen => (punkt ? FRAGEN[punkt] : undefined) ?? FRAGEN_FREI;

/** Die Einschätzung zum Punkt; `null` = Antwort fehlt, auch bei einem alten Entwurf mit einer Antwort, die es hier nicht gibt. */
export function lageAus(f: Fragen, antwort: Einschaetzung | null): Einschaetzung | null {
  if (typeof f.lage === "string") return f.lage;
  return f.lage.optionen.some((o) => o.wert === antwort) ? antwort : null;
}

/** Die Beschreibung der Meldung: was getippt wurde, sonst was Punkt und Antwort schon sagen. Leer = Angabe fehlt. */
export function beschreibungAus(f: Fragen, text: string, lage: Einschaetzung | null): string {
  if (text.trim()) return text.trim();
  const antwort = typeof f.lage === "string" ? undefined : f.lage.optionen.find((o) => o.wert === lage)?.satz;
  return antwort ?? f.satz ?? "";
}
