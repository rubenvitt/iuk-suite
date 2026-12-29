/**
 * Typen des Wikis, geteilt von App, HTTP-API und MCP. Ohne `"use client"` und ohne Node-Importe (Falle 6): die
 * Oberfläche liest dieselben Typen und Fehlercodes.
 */

/** Recht eines API-Schlüssels. `schreiben` schließt lesen ein. */
export type Recht = "lesen" | "schreiben";

/** Gültigkeit eines Freigabelinks in Tagen; `null` = unbegrenzt. */
export type FreigabeGueltigkeit = null | 30 | 90;
export const FREIGABE_GUELTIGKEITEN: readonly FreigabeGueltigkeit[] = [null, 30, 90];

/**
 * Wer handelt. Jeder Vorgang (`vorgaenge.ts`) bekommt einen Akteur und prüft dessen Rechte am Bereich aus der
 * Datenbank, nie aus der Eingabe (IDOR).
 * - `person`: angemeldet (App oder MCP); `zugang`/`admin` aus den Pocket-ID-Gruppen der Sitzung, `gruppen` sind die
 *   Kennungen der Wiki-Gruppen, in denen die Person Mitglied ist — aus der Datenbank (`gruppenVon`, WIKI-3).
 * - `schluessel`: ein API-Schlüssel (`wk_…`), Recht und Bereiche aus der Datenbank (`schluesselPruefen`).
 * - `freigabe`: wer einen gültigen Freigabelink geöffnet hat — darf genau diesen Bereich lesen.
 */
export type Akteur =
  | { art: "person"; sub: string; name: string; gruppen: readonly string[]; zugang: boolean; admin: boolean }
  | { art: "schluessel"; id: string; name: string; recht: Recht; bereichIds: readonly string[] }
  | { art: "freigabe"; bereichId: string };

export type FehlerCode = "nicht_gefunden" | "verboten" | "konflikt" | "ungueltig" | "zu_gross" | "dateityp" | "schadsoftware" | "pruefung_nicht_moeglich";

/**
 * Eine erwartbare Ablehnung. Jeder Eingang macht daraus seine Antwort: die App einen Satz am Bildschirm, die
 * API einen Status (`httpStatus`), das MCP eine Fehlermeldung. Alles andere ist ein Programmfehler und fliegt weiter.
 *
 * Was ein Akteur nicht lesen darf, ist für ihn `nicht_gefunden`, nie `verboten`: so verrät keine Antwort, ob es
 * einen Bereich oder eine Seite gibt. `verboten` heißt „du siehst es, darfst es aber nicht ändern“.
 */
export class WikiFehler extends Error {
  constructor(readonly code: FehlerCode, message: string, readonly felder?: Record<string, string>) {
    super(message);
    this.name = "WikiFehler";
  }
}

/** Gespeichert wurde nicht: die Seite hat inzwischen eine neuere Fassung. */
export class RevisionsKonflikt extends WikiFehler {
  constructor(readonly aktuelleRevision: number) {
    super("konflikt", "Die Seite wurde inzwischen geändert. Lade sie neu und übernimm deine Änderung.");
    this.name = "RevisionsKonflikt";
  }
}

export function httpStatus(code: FehlerCode): number {
  switch (code) {
    case "nicht_gefunden": return 404;
    case "verboten": return 403;
    case "konflikt": return 409;
    case "zu_gross": return 413;
    case "dateityp": return 415;
    case "ungueltig":
    case "schadsoftware": return 422;
    case "pruefung_nicht_moeglich": return 503;
  }
}

export type Ergebnis<T> = { ok: true; wert: T } | { ok: false; code: FehlerCode; fehler: string; felder?: Record<string, string>; revision?: number };

/** Führt `arbeit` aus und macht aus einem `WikiFehler` ein Ergebnis — für Server Actions und MCP-Werkzeuge. */
export async function alsErgebnis<T>(arbeit: () => T | Promise<T>): Promise<Ergebnis<T>> {
  try {
    return { ok: true, wert: await arbeit() };
  } catch (e) {
    if (e instanceof RevisionsKonflikt) return { ok: false, code: e.code, fehler: e.message, revision: e.aktuelleRevision };
    if (e instanceof WikiFehler) return { ok: false, code: e.code, fehler: e.message, ...(e.felder ? { felder: e.felder } : {}) };
    throw e;
  }
}

// ---------------------------------------------------------------- Abbilder für die App (mit Personenbezug)

export interface BereichDTO {
  id: string;
  name: string;
  slug: string;
  sortierung: number;
  /** Ob der Akteur hier Seiten anlegen und ändern darf. */
  darfSchreiben: boolean;
  /** Ein Freigabelink ist an und nicht abgelaufen (Kennzeichen in der Seitenleiste). */
  freigabeAktiv: boolean;
}

export interface FreigabeDTO {
  an: boolean;
  /** Der Token für den Link `/o/<token>`; `null`, solange nie einer erzeugt wurde. */
  token: string | null;
  gueltigTage: FreigabeGueltigkeit;
  ablaufAm: number | null;
  abgelaufen: boolean;
  aufrufe30Tage: number;
  letzterAufruf: number | null;
}

/** Was nur Modul-Admins sehen: Zugriff und Freigabe. */
export interface BereichVerwaltungDTO extends BereichDTO {
  /** Alle mit Zugang zum Wiki dürfen lesen. */
  lesenAlle: boolean;
  /** Kennungen der Wiki-Gruppen (`GruppeKurzDTO.id`). */
  lesen: string[];
  schreiben: string[];
  freigabe: FreigabeDTO;
}

export interface SeiteKurzDTO {
  id: string;
  bereichId: string;
  elternId: string | null;
  titel: string;
  slug: string;
  sortierung: number;
  geaendertAm: number;
}

/** Knoten des Seitenbaums (`baumAus`). */
export interface SeitenKnoten extends SeiteKurzDTO {
  kinder: SeitenKnoten[];
}

export interface SeiteDTO extends SeiteKurzDTO {
  inhalt: string;
  revision: number;
  angelegtAm: number;
  /** Anzeigename der Person, die zuletzt gespeichert hat — nur in der App, nie über API/MCP (`dto.ts`). */
  geaendertVonName: string | null;
  /** Gesetzt, wenn die Seite im Papierkorb liegt. */
  geloeschtAm: number | null;
}

export interface RevisionDTO {
  nr: number;
  titel: string;
  notiz: string;
  am: number;
  vonName: string | null;
}

export interface RevisionMitInhaltDTO extends RevisionDTO {
  inhalt: string;
}

export interface DateiDTO {
  id: string;
  seiteId: string;
  name: string;
  mime: string;
  art: "bild" | "anhang";
  groesse: number;
  angelegtAm: number;
  /** Der Pfad, unter dem Markdown die Datei einbindet (`/dateien/<id>`, `pfade.ts`). */
  pfad: string;
}

/** Ein Stück des Auszugs eines Suchtreffers; `treffer` = das gesuchte Wort. */
export interface AuszugTeil { text: string; treffer: boolean }

export interface SuchTrefferDTO {
  seiteId: string;
  bereichId: string;
  bereichName: string;
  bereichSlug: string;
  titel: string;
  slug: string;
  auszug: AuszugTeil[];
}

export interface SchluesselDTO {
  id: string;
  name: string;
  /** Die ersten Zeichen (`wk_` plus vier), zum Unterscheiden. */
  anfang: string;
  recht: Recht;
  bereichIds: string[];
  angelegtAm: number;
  zuletztAm: number | null;
  widerrufenAm: number | null;
}

// ---------------------------------------------------------------- Gruppen (nur Modul-Admins, nie API/MCP)

export interface GruppeKurzDTO {
  id: string;
  name: string;
}

export interface MitgliedDTO {
  /** OIDC-`sub`. */
  nutzer: string;
  name: string;
}

export interface GruppeDTO extends GruppeKurzDTO {
  mitglieder: MitgliedDTO[];
  /** In wie vielen Bereichen die Gruppe beim Lesen oder Schreiben steht. */
  bereiche: number;
}

export interface PersonVorschlag {
  nutzer: string;
  name: string;
  email: string | null;
}
