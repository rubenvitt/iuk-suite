/**
 * Was die Seiten der Gerätewartung herausgeben — serialisierbar, damit es über die RSC-Grenze in die
 * Client-Inseln geht (Falle 9). Kein `"use client"` (Falle 6).
 */
import type { FristStand, Wer, Zustand } from "./fristen";
import type { PlanPruefart, PlanPunkt, PruefartZeile } from "./pruefplan";
import type { GeraetSchritt, PlanSchritt } from "./wartungsplan";

export interface GruppeDTO {
  id: string;
  name: string;
  /** Wer die Gruppe verwaltet (IDA-337), nach Namen. */
  verwalter: VerwalterDTO[];
  geraete: number;
}

export interface VerwalterDTO {
  /** OIDC-`sub`. */
  nutzer: string;
  name: string;
}

export interface PersonVorschlag {
  nutzer: string;
  name: string;
  email: string | null;
}

/** Eine Prüfung des Katalogs mit den Wartungsplänen, die sie haben, und der Zahl der Geräte, an denen sie gilt. */
export interface PruefartDTO extends PruefartZeile {
  arten: string[];
  geraete: number;
}

/** Ein Schritt am Telefon; bei einer Materialkiste eine Position ihrer Inhaltsliste. */
export interface CheckpunktDTO {
  id: string;
  text: string;
  hinweis: string;
  /** Nur beim Durchzählen einer Materialkiste: die Soll-Menge der Position. */
  soll?: number;
  /** Wie oft der Schritt dran ist („Jedes Vierteljahr“), Überschrift am Telefon. */
  takt?: string;
}

/** Eine Position der Inhaltsliste einer Materialkiste (IDA-335). */
export interface InhaltDTO {
  id: string;
  text: string;
  soll: number;
  bemerkung: string;
}

/** Eine Geräteart, also ein Wartungsplan (IDA-520). */
export interface ArtDTO {
  id: string;
  name: string;
  einzahl: string;
  ikone: string;
  stundenPflicht: boolean;
  kiste: boolean;
  /** Was man selbst macht, in der Reihenfolge des Plans. */
  schritte: PlanSchritt[];
  /** Was jemand anderes macht, in der Reihenfolge des Katalogs. */
  pruefungen: PlanPruefart[];
  geraete: number;
  /** Stand beim Laden (`aktualisiert_am`): wer speichert, schickt ihn mit, damit keine fremde Änderung untergeht. */
  stand: number;
}

export interface GeraetZeile {
  id: string;
  name: string;
  hersteller: string;
  typ: string;
  seriennr: string;
  /** Die Nummer in HiOrg (IDA-541); leer, wenn keine eingetragen ist. */
  hiorgId: string;
  gruppeId: string;
  gruppeName: string;
  artId: string;
  artEinzahl: string;
  ikone: string;
  stundenPflicht: boolean;
  /** Materialkiste mit Inhaltsliste (IDA-335). */
  kiste: boolean;
  ortArt: "lager" | "fahrzeug";
  ort: string;
  fahrzeugId: string | null;
  /** Das Fach auf dem Fahrzeug (IDA-477); leer, wenn unbekannt oder im Lager. */
  fach: string;
  /** Kommt aus dem Lagerbuch (IDA-477): Name, Ort, Fach, HiOrg-ID und Ausmustern führt dann das Lagerbuch. */
  ausLagerbuch: boolean;
  stunden: number | null;
  /** Freitext für den Steckbrief am QR-Code (IDA-300). */
  hinweise: string;
  /** Wie man das Gerät bzw. die Kiste durchgeht (IDA-372). */
  pruefanleitung: string;
  aktiv: boolean;
  zustand: Zustand;
  /** Die Kurzadresse ohne QR-Code (IDA-520). */
  kurz: string | null;
  /** Was man selbst macht, mit dem Stand am Gerät (IDA-520). */
  schritte: GeraetSchritt[];
  /** Was jemand anderes macht: die Prüfungen des Plans und die zusätzlichen (IDA-368). */
  plan: PlanPunkt[];
  staende: FristStand[];
  naechste: FristStand | null;
  offeneMaengel: number;
  /** Davon beim Durchzählen als fehlend gemeldet. */
  fehlend: number;
  /** Es ist gerade etwas aus der Kiste unterwegs (IDA-372). */
  unterwegs: boolean;
  /** Zuletzt als eingesetzt vermerkt, noch nicht zurück (IDA-369). */
  imEinsatz: boolean;
}

/** Eine Entnahme für die Akte; `zurueckAm` null heißt: noch unterwegs. */
export interface EntnahmeDTO {
  id: string;
  wer: string;
  zweck: string;
  ganz: boolean;
  seit: number;
  zurueckAm: number | null;
  zurueckWer: string | null;
  positionen: string[];
}

export interface EintragDTO {
  id: string;
  geraetId: string;
  geraetName: string;
  typ: "pruefung" | "erledigt" | "stunden" | "mangel" | "behoben" | "einsatz" | "rueckkehr";
  titel: string;
  am: string;
  stunden: number | null;
  wer: string;
  notiz: string;
  ergebnis: Zustand | null;
  /** `spaeter`: „Heute nicht“, der Schritt blieb fällig. */
  antworten: { text: string; ok: boolean; spaeter?: boolean }[] | null;
  maengel: number;
}

export interface MangelDTO {
  id: string;
  geraetId: string;
  geraetName: string;
  ort: string;
  gruppeName: string;
  text: string;
  foto: boolean;
  einsatzbereit: boolean;
  gemeldetAm: number;
  gemeldetVon: string;
  behobenAm: number | null;
  behobenVon: string | null;
}

/** Eine Unterlage am Gerät (IDA-300); die Datei liefert `g/[id]/unterlagen/[uid]` aus. */
export interface UnterlageDTO {
  id: string;
  titel: string;
  typ: "pdf" | "bild";
  bytes: number;
}

export interface FristZeile {
  geraet: Pick<GeraetZeile, "id" | "name" | "ort" | "gruppeName">;
  frist: FristStand;
}

export type { GeraetSchritt, PlanPunkt, PlanSchritt, Wer, Zustand };

/** Ergebnis einer Server Action, mit Fehlern am Feld. */
/** `stand`: der Wartungsplan nach dem Speichern (`ArtDTO.stand`), für die nächste Änderung. */
/** `weiter`: nach dem Zurücklegen die Wartung, die jetzt fällig ist (`rueckkehr`; das Telefon geht dorthin). */
export type Ergebnis = { ok: true; id?: string; weiter?: string; stand?: number } | { ok: false; fehler: string; feldFehler?: Record<string, string> };

/** Orte, die schon vorkommen, je Art — Vorschläge im Gerät-Formular. */
export interface BekannteOrte {
  lager: string[];
  fahrzeug: string[];
}
