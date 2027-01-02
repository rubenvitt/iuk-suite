/**
 * Eingaben der Gerätewartung, geprüft auf dem Server (Actions und Route Handler). Die Grenzen lesen auch die
 * Formulare — deshalb ohne `"use client"` (Falle 6).
 */
import { z } from "zod";
import { zodFehler } from "@/core/formular/fehler";
import type { Icons8Name } from "@/core/ikonen/katalog";
import { KURZ_ADRESSE_MAX, KURZ_BELEGT, KURZ_MUSTER } from "./kurz";
import { VORLAGEN } from "./vorlagen";

export const NAME_MAX = 80;
export const KURZ_MAX = 60;
export const NOTIZ_MAX = 500;
export const PUNKT_MAX = 120;
export const STUNDEN_MAX = 1_000_000;
/** Positionen einer Materialkiste (IDA-335) — sie müssen noch auf ein Etikett passen. */
export const INHALT_MAX = 40;
export const SOLL_MAX = 9999;

/** Zeichen, aus denen eine Geräteart wählt. */
export const ART_IKONEN: readonly { name: Icons8Name; titel: string }[] = [
  { name: "engine", titel: "Motor" },
  { name: "fire", titel: "Flamme" },
  { name: "charging-battery", titel: "Akku" },
  { name: "computer", titel: "Rechner" },
  { name: "flashlight", titel: "Leuchte" },
  { name: "wind", titel: "Lüfter" },
  { name: "walkie-talkie", titel: "Funk" },
  { name: "monitor", titel: "Bildschirm" },
  { name: "tent", titel: "Zelt" },
  { name: "package", titel: "Kiste" },
  { name: "heart-pulse", titel: "Medizin" },
  { name: "water", titel: "Wasser" },
  { name: "wrench", titel: "Werkzeug" },
  { name: "phone", titel: "Telefon" },
  { name: "drone", titel: "Drohne" },
  { name: "server", titel: "Server" },
  { name: "print", titel: "Drucker" },
];

export function artIkone(name: string): Icons8Name {
  return ART_IKONEN.find((i) => i.name === name)?.name ?? "wrench";
}

export const idSchema = z.string().uuid();

const tag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Bitte ein Datum wählen.");
const stunden = z.number({ error: "Die Betriebsstunden müssen eine Zahl sein." }).int("Bitte ganze Betriebsstunden eingeben.")
  .min(0, "Die Betriebsstunden können nicht unter 0 liegen.").max(STUNDEN_MAX, "So viele Betriebsstunden sind nicht möglich. Lies den Zähler bitte noch einmal ab.").nullable();
const zuLang = (was: string, max: number) => `${was} darf höchstens ${max} Zeichen lang sein.`;
const pflicht = (was: string, max: number, meldung: string) => z.string().trim().min(1, meldung).max(max, zuLang(was, max));
const frei = (was: string, max: number) => z.string().trim().max(max, zuLang(was, max));
const gewaehlt = (meldung: string) => z.string({ error: meldung }).uuid(meldung);
const GRUPPE = "Wähl eine Gruppe.";
const PLAN = "Wähl einen Wartungsplan.";

export const geraetEingabe = z.object({
  gruppeId: gewaehlt(GRUPPE),
  artId: gewaehlt(PLAN),
  name: pflicht("Die Bezeichnung", NAME_MAX, "Bitte eine Bezeichnung angeben."),
  hersteller: frei("Der Hersteller", KURZ_MAX),
  typ: frei("Der Typ", KURZ_MAX),
  seriennr: frei("Die Seriennummer", KURZ_MAX),
  /** Freiwillig und ohne Formatprüfung (IDA-541): „123K12345“ ist nur der übliche Aufbau. */
  hiorgId: frei("Die HiOrg-ID", KURZ_MAX).default(""),
  ortArt: z.enum(["lager", "fahrzeug"]),
  ort: pflicht("Der Ort", NAME_MAX, "Gib an, wo das Gerät steht."),
  /** Das Fahrzeug der Fahrzeugverwaltung (IDA-342); `null` im Lager und bei einem Fahrzeug von woanders. */
  fahrzeugId: z.string().min(1).max(100).nullable().default(null),
  /** Das Fach auf dem Fahrzeug (IDA-477). Im Lager ohne Bedeutung, gespeichert wird dann leer. */
  fach: frei("Das Fach", NAME_MAX).default(""),
  stunden,
  hinweise: frei("Der Text unter „Hinweise am Gerät“", NOTIZ_MAX).default(""),
  pruefanleitung: frei("Die Anleitung zur Wartung", NOTIZ_MAX).default(""),
  /** Die Kurzadresse (IDA-520); fehlt sie, bleibt sie, wie sie ist, bzw. entsteht aus dem Namen. */
  kurz: z.string().trim().toLowerCase().max(KURZ_ADRESSE_MAX, zuLang("Die Kurzadresse", KURZ_ADRESSE_MAX))
    .regex(KURZ_MUSTER, "Die Kurzadresse darf nur Kleinbuchstaben ohne Umlaute, Ziffern und Bindestriche enthalten.").refine((k) => !KURZ_BELEGT.has(k), "Diese Kurzadresse ist schon vergeben. Nimm bitte eine andere.").optional(),
});
export type GeraetEingabe = z.infer<typeof geraetEingabe>;

/** Beim Anlegen darf statt eines Wartungsplans eine Vorlage stehen; der Plan entsteht dann mit (IDA-520). */
export const geraetNeuEingabe = geraetEingabe.extend({
  artId: idSchema.nullable().default(null),
  vorlage: z.string().refine((v) => VORLAGEN.some((x) => x.id === v), "Diese Vorlage gibt es nicht.").nullable().default(null),
}).refine((g) => (g.artId === null) !== (g.vorlage === null), { message: "Wähl einen Wartungsplan oder eine Vorlage.", path: ["artId"] });
export type GeraetNeuEingabe = z.infer<typeof geraetNeuEingabe>;

/** Geräte aus dem Lagerbuch bestätigen (IDA-477, IDA-559). Die IDs sind die des Lagerbuchs; Angaben nur zu einem einzelnen Gerät. */
export const lagerbuchUebernahme = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1, "Bitte mindestens ein Gerät wählen.").max(200, "Bitte höchstens 200 Geräte auf einmal wählen."),
  gruppeId: gewaehlt(GRUPPE),
  artId: gewaehlt(PLAN),
  hersteller: geraetEingabe.shape.hersteller.optional(),
  typ: geraetEingabe.shape.typ.optional(),
  seriennr: geraetEingabe.shape.seriennr.optional(),
  hiorgId: frei("Die HiOrg-ID", KURZ_MAX).optional(),
}).refine((e) => e.ids.length === 1 || !(e.hersteller || e.typ || e.seriennr || e.hiorgId), { message: "Hersteller, Typ und Nummern gehen nur bei einem einzelnen Gerät.", path: ["ids"] });

export const erledigtEingabe = z.object({
  pruefartId: idSchema,
  am: tag,
  stunden,
  wer: frei("Der Name unter „Fachfirma“ oder „Prüfer“", NAME_MAX),
  notiz: frei("Die Bemerkung", NOTIZ_MAX),
});
export type ErledigtEingabe = z.infer<typeof erledigtEingabe>;

/** `sendung` (IDA-358): die Sendungs-ID des Telefons, wird die ID des Eintrags — optional für offene alte Seiten. */
/** `korrektur` (IDA-381): ein kleinerer Stand als der letzte, nur für Verwaltende der Gruppe des Geräts. */
export const stundenEingabe = z.object({ stunden: z.number().int().min(0).max(STUNDEN_MAX), sendung: idSchema.optional(), korrektur: z.boolean().optional() });

const monate = z.number().int("Gib den Abstand in ganzen Monaten an.").min(1, "Der Abstand muss mindestens 1 Monat sein.").max(120, "Der Abstand darf höchstens 120 Monate sein.").nullable();
const intervallStunden = z.number().int("Gib den Abstand in ganzen Betriebsstunden an.").min(1, "Der Abstand muss mindestens 1 Betriebsstunde sein.")
  .max(100_000, "Der Abstand darf höchstens 100.000 Betriebsstunden sein.").nullable();

const wer = z.enum(["fachfirma", "elektrofachkraft"]);
const EINER: [(f: { monate: number | null; stunden: number | null }) => boolean, { message: string; path: string[] }] =
  [(f) => f.monate !== null || f.stunden !== null, { message: "Gib an, wie oft geprüft wird: nach Monaten oder nach Betriebsstunden.", path: ["monate"] }];

/** Eine Prüfung des Katalogs, die jemand anderes macht (IDA-368). */
export const pruefartEingabe = z.object({ name: pflicht("Der Name der Prüfung", KURZ_MAX, "Bitte die Prüfung benennen."), wer, monate, stunden: intervallStunden }).refine(...EINER);
export type PruefartEingabe = z.infer<typeof pruefartEingabe>;

const einmalig = <K extends string>(feld: K) => (l: readonly Record<K, string>[]) => new Set(l.map((x) => x[feld])).size === l.length;
export const SCHRITTE_MAX = 60;

/**
 * Ein Schritt im Wartungsplan (IDA-520): nach Monaten und/oder Betriebsstunden, oder bei einem Anlass. Die Kennung
 * zieht, wer den Schritt anlegt; so lässt sich ein entfernter Schritt mit seinem Stand zurückholen. Fehlt `seit`,
 * zählt ein neuer Schritt oder ein geändertes Intervall ab heute.
 */
export const schrittEingabe = z.object({
  id: idSchema,
  text: pflicht("Der Name eines Schritts", PUNKT_MAX, "Bitte den Schritt benennen."),
  hinweis: frei("Der Hinweis zu einem Schritt", NOTIZ_MAX).default(""),
  monate: monate.default(null),
  stunden: intervallStunden.default(null),
  anlass: z.enum(["einsatz", "rueckkehr"]).nullable().default(null),
  seit: tag.nullable().optional(),
}).refine((s) => (s.anlass === null) === (s.monate !== null || s.stunden !== null), { message: "Gib bei jedem Schritt an, wie oft er dran ist: nach einem Abstand oder vor bzw. nach dem Einsatz.", path: ["monate"] });
export type SchrittEingabe = z.infer<typeof schrittEingabe>;
const schritte = z.array(schrittEingabe).max(SCHRITTE_MAX, `Ein Wartungsplan darf höchstens ${SCHRITTE_MAX} Schritte haben.`).refine(einmalig("id"), "Jeder Schritt darf nur einmal vorkommen.");

/** Ein ganzer Wartungsplan (IDA-520), so wie er danach dasteht. */
export const planEingabe = z.object({
  name: pflicht("Der Name", KURZ_MAX, "Bitte dem Wartungsplan einen Namen geben."),
  ikone: z.string().max(40),
  stundenPflicht: z.boolean().default(false),
  kiste: z.boolean().default(false),
  schritte,
  /**
   * Was jemand anderes macht. Eine bekannte Kennung ist eine Prüfung des Katalogs; eine neue legt sie dort an, außer
   * es gibt dort schon eine mit diesem Namen.
   */
  pruefungen: z.array(z.object({ id: idSchema, name: pflicht("Der Name der Prüfung", KURZ_MAX, "Bitte die Prüfung benennen."), wer, monate, stunden: intervallStunden.default(null) }).refine(...EINER))
    .max(20, "Ein Wartungsplan darf höchstens 20 Prüfungen haben.").refine(einmalig("id"), "Jede Prüfung darf nur einmal vorkommen."),
}).refine((a) => !(a.kiste && a.stundenPflicht), { message: "Eine Materialkiste hat keine Betriebsstunden.", path: ["stundenPflicht"] });
export type PlanEingabe = z.input<typeof planEingabe>;

const takt = z.object({ monate, stunden: intervallStunden }).refine(...EINER).nullable();

/** Wo ein Gerät von seinem Wartungsplan abweicht. Ein fehlender Teil bleibt, wie er ist; sonst gilt er ganz. */
export const geraetPlanEingabe = z.object({
  /** Schritte des Plans: abgewählt, oder mit eigenem Intervall. Was hier fehlt, gilt wie im Plan. */
  schritte: z.array(z.object({ id: idSchema, an: z.boolean(), eigenes: takt.default(null), seit: tag.nullable().optional() }))
    .max(SCHRITTE_MAX).refine(einmalig("id"), "Jeder Schritt darf nur einmal vorkommen.").optional(),
  /** Schritte nur für dieses Gerät. */
  eigene: schritte.optional(),
  /** Prüfungen, die jemand anderes macht: abgewählt, zusätzlich oder mit eigenem Intervall. */
  pruefungen: z.array(z.object({ id: idSchema, an: z.boolean(), eigenes: takt.default(null) })).max(40)
    .refine(einmalig("id"), "Jede Prüfung darf nur einmal vorkommen.").optional(),
});
export type GeraetPlanEingabe = z.input<typeof geraetPlanEingabe>;

/** Die Inhaltsliste einer Materialkiste, ganz (IDA-335): Reihenfolge wie übergeben. */
export const inhaltEingabe = z.array(z.object({
  id: idSchema.nullable(),
  text: pflicht("Der Name einer Position", PUNKT_MAX, "Gib bei jeder Position an, was in der Kiste liegt."),
  soll: z.number({ message: "Gib bei jeder Position eine Menge an." }).int("Die Menge muss eine ganze Zahl sein.").min(1, "Die Menge muss mindestens 1 sein.").max(SOLL_MAX, `Die Menge darf höchstens ${SOLL_MAX} sein.`),
  bemerkung: frei("Die Bemerkung", KURZ_MAX),
})).max(INHALT_MAX, `Die Inhaltsliste darf höchstens ${INHALT_MAX} Positionen haben.`);
export type InhaltEingabe = z.infer<typeof inhaltEingabe>;

export const gruppeEingabe = z.object({
  name: pflicht("Der Name der Gruppe", 40, "Bitte der Gruppe einen Namen geben."),
});

/** Eine Person einer Gruppe zuordnen oder dort entfernen (IDA-337). */
export const verwalterEingabe = z.object({ gruppeId: idSchema, nutzer: z.string().trim().min(1).max(200) }).strict();
export type GruppeEingabe = z.infer<typeof gruppeEingabe>;

/** Die Prüfung am Gerät, wie sie die Route bekommt (Fotos getrennt im multipart). */
export const pruefungEingabe = z.object({
  /** Vom Telefon je Prüfung einmal gezogen: kommt sie zweimal an, steht sie trotzdem nur einmal da. */
  sendung: idSchema,
  /** Welche Wartung (IDA-520); fehlt sie, die fällige wie beim Öffnen ohne Auswahl. */
  art: z.enum(["wartung", "einsatz", "rueckkehr"]).optional(),
  stunden,
  antworten: z.array(z.object({
    punktId: idSchema, ok: z.boolean(), text: frei("Die Beschreibung eines Mangels", NOTIZ_MAX),
    /** „Heute nicht“ (IDA-520): der Schritt bleibt fällig. */
    spaeter: z.boolean().optional(),
    /** Nur beim Durchzählen: Soll-Menge, Wortlaut und Bemerkung der Position, gegen die gezählt wurde (IDA-335). */
    soll: z.number().int().min(1).max(SOLL_MAX).optional(),
    punkt: z.string().max(PUNKT_MAX).optional(),
    hinweis: z.string().max(KURZ_MAX).optional(),
    /** Nur beim Durchzählen: so viele dieser Position sind gerade unterwegs (IDA-372); fehlt = 0. */
    unterwegs: z.number().int().min(0).max(SOLL_MAX).optional(),
  })).max(SCHRITTE_MAX * 2)
    .refine(einmalig("punktId"), "Jeder Schritt darf nur einmal vorkommen."),
  ergebnis: z.enum(["ok", "mangel", "defekt"]),
  notiz: frei("Die Bemerkung", NOTIZ_MAX),
  /** Entnahme-ID der offenen ganzen Entnahme: dieses Durchzählen legt die Kiste zurück (IDA-372). */
  rueckgabe: idSchema.optional(),
});
export type PruefungEingabe = z.infer<typeof pruefungEingabe>;

/** „Wird eingesetzt“ bzw. „Zurück“ (IDA-369). */
export const anlassEingabe = z.enum(["einsatz", "rueckkehr"]);

export const mangelEingabe = z.object({
  text: pflicht("Die Beschreibung", NOTIZ_MAX, "Bitte kurz beschreiben, was los ist."),
  einsatzbereit: z.boolean(),
  /** Nur ohne Anmeldung: wer meldet, freiwillig (IDA-337). */
  name: frei("Dein Name", NAME_MAX).default(""),
});

/** Titel einer Unterlage am Gerät (IDA-300), z. B. „Kurzanleitung“. */
export const unterlageTitel = pflicht("Der Titel", KURZ_MAX, "Bitte die Unterlage benennen.");
/** Höchstens so viele Unterlagen je Gerät. */
export const UNTERLAGEN_MAX = 12;

/** Erste Meldung je Feld aus einem Zod-Fehler. */
export function feldFehlerAus(fehler: z.ZodError): Record<string, string> {
  return zodFehler(fehler) ?? {};
}

/** Eine Entnahme aus einer Kiste (IDA-372); `sendung` macht sie idempotent. */
export const entnahmeEingabe = z.object({
  sendung: idSchema,
  ganz: z.boolean(),
  zweck: frei("Der Zweck", KURZ_MAX).default(""),
  positionen: z.array(z.object({ inhaltId: idSchema, menge: z.number().int().min(1).max(SOLL_MAX) })).max(INHALT_MAX),
});
export type EntnahmeEingabe = z.infer<typeof entnahmeEingabe>;

export const rueckgabeEingabe = z.object({
  entnahmeId: idSchema,
  // je Position: was jetzt zurückkommt, ob der Rest fehlt, und die Offen-Menge, die auf dem Bildschirm stand
  positionen: z.array(z.object({
    positionId: idSchema, zurueck: z.number().int().min(0).max(SOLL_MAX), fehlt: z.boolean(), offen: z.number().int().min(1),
  })).max(INHALT_MAX),
});
export type RueckgabeEingabe = z.infer<typeof rueckgabeEingabe>;
