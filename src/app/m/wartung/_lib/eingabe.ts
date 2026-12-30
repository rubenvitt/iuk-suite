/**
 * Eingaben der Gerätewartung, geprüft auf dem Server (Actions und Route Handler). Die Grenzen lesen auch die
 * Formulare — deshalb ohne `"use client"` (Falle 6).
 */
import { z } from "zod";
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
const stunden = z.number().int("Bitte ganze Stunden.").min(0, "Nicht negativ.").max(STUNDEN_MAX).nullable();
const pflicht = (max: number, meldung: string) => z.string().trim().min(1, meldung).max(max, `Höchstens ${max} Zeichen.`);
const frei = (max: number) => z.string().trim().max(max, `Höchstens ${max} Zeichen.`);

export const geraetEingabe = z.object({
  gruppeId: idSchema,
  artId: idSchema,
  name: pflicht(NAME_MAX, "Bitte eine Bezeichnung angeben."),
  hersteller: frei(KURZ_MAX),
  typ: frei(KURZ_MAX),
  seriennr: frei(KURZ_MAX),
  ortArt: z.enum(["lager", "fahrzeug"]),
  ort: pflicht(NAME_MAX, "Wo steht das Gerät?"),
  /** Das Fahrzeug der Fahrzeugverwaltung (IDA-342); `null` im Lager und bei einem Fahrzeug von woanders. */
  fahrzeugId: z.string().min(1).max(100).nullable().default(null),
  /** Das Fach auf dem Fahrzeug (IDA-477). Im Lager ohne Bedeutung, gespeichert wird dann leer. */
  fach: frei(NAME_MAX).default(""),
  stunden,
  hinweise: frei(NOTIZ_MAX).default(""),
  pruefanleitung: frei(NOTIZ_MAX).default(""),
  /** Die Kurzadresse (IDA-520); fehlt sie, bleibt sie, wie sie ist, bzw. entsteht aus dem Namen. */
  kurz: z.string().trim().toLowerCase().max(KURZ_ADRESSE_MAX, `Höchstens ${KURZ_ADRESSE_MAX} Zeichen.`)
    .regex(KURZ_MUSTER, "Nur a–z, 0–9 und Bindestrich.").refine((k) => !KURZ_BELEGT.has(k), "Diese Adresse ist schon vergeben.").optional(),
});
export type GeraetEingabe = z.infer<typeof geraetEingabe>;

/** Beim Anlegen darf statt eines Wartungsplans eine Vorlage stehen; der Plan entsteht dann mit (IDA-520). */
export const geraetNeuEingabe = geraetEingabe.extend({
  artId: idSchema.nullable().default(null),
  vorlage: z.string().refine((v) => VORLAGEN.some((x) => x.id === v), "Diese Vorlage gibt es nicht.").nullable().default(null),
}).refine((g) => (g.artId === null) !== (g.vorlage === null), { message: "Was ist es für ein Gerät?", path: ["artId"] });
export type GeraetNeuEingabe = z.infer<typeof geraetNeuEingabe>;

/** Geräte aus dem Lagerbuch übernehmen (IDA-477). Die IDs sind die des Lagerbuchs. */
export const lagerbuchUebernahme = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1, "Bitte mindestens ein Gerät wählen.").max(200),
  gruppeId: idSchema,
  artId: idSchema,
});

export const erledigtEingabe = z.object({
  pruefartId: idSchema,
  am: tag,
  stunden,
  wer: frei(NAME_MAX),
  notiz: frei(NOTIZ_MAX),
});
export type ErledigtEingabe = z.infer<typeof erledigtEingabe>;

/** `sendung` (IDA-358): die Sendungs-ID des Telefons, wird die ID des Eintrags — optional für offene alte Seiten. */
/** `korrektur` (IDA-381): ein kleinerer Stand als der letzte, nur für Verwaltende der Gruppe des Geräts. */
export const stundenEingabe = z.object({ stunden: z.number().int().min(0).max(STUNDEN_MAX), sendung: idSchema.optional(), korrektur: z.boolean().optional() });

const monate = z.number().int("Bitte ganze Monate.").min(1, "Mindestens 1.").max(120, "Höchstens 120.").nullable();
const intervallStunden = z.number().int("Bitte ganze Stunden.").min(1, "Mindestens 1.").max(100_000).nullable();

const wer = z.enum(["fachfirma", "elektrofachkraft"]);
const EINER: [(f: { monate: number | null; stunden: number | null }) => boolean, { message: string; path: string[] }] =
  [(f) => f.monate !== null || f.stunden !== null, { message: "Monate oder Stunden angeben.", path: ["monate"] }];

/** Eine Prüfung des Katalogs, die jemand anderes macht (IDA-368). */
export const pruefartEingabe = z.object({ name: pflicht(KURZ_MAX, "Bitte die Prüfung benennen."), wer, monate, stunden: intervallStunden }).refine(...EINER);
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
  text: pflicht(PUNKT_MAX, "Bitte den Schritt benennen."),
  hinweis: frei(NOTIZ_MAX).default(""),
  monate: monate.default(null),
  stunden: intervallStunden.default(null),
  anlass: z.enum(["einsatz", "rueckkehr"]).nullable().default(null),
  seit: tag.nullable().optional(),
}).refine((s) => (s.anlass === null) === (s.monate !== null || s.stunden !== null), { message: "Wie oft? Entweder ein Intervall oder vor bzw. nach dem Einsatz.", path: ["monate"] });
export type SchrittEingabe = z.infer<typeof schrittEingabe>;
const schritte = z.array(schrittEingabe).max(SCHRITTE_MAX, `Höchstens ${SCHRITTE_MAX} Schritte.`).refine(einmalig("id"), "Jeder Schritt nur einmal.");

/** Ein ganzer Wartungsplan (IDA-520), so wie er danach dasteht. */
export const planEingabe = z.object({
  name: pflicht(KURZ_MAX, "Bitte einen Namen angeben."),
  ikone: z.string().max(40),
  stundenPflicht: z.boolean().default(false),
  kiste: z.boolean().default(false),
  schritte,
  /**
   * Was jemand anderes macht. Eine bekannte Kennung ist eine Prüfung des Katalogs; eine neue legt sie dort an, außer
   * es gibt dort schon eine mit diesem Namen.
   */
  pruefungen: z.array(z.object({ id: idSchema, name: pflicht(KURZ_MAX, "Bitte die Prüfung benennen."), wer, monate, stunden: intervallStunden.default(null) }).refine(...EINER))
    .max(20).refine(einmalig("id"), "Jede Prüfung nur einmal."),
}).refine((a) => !(a.kiste && a.stundenPflicht), { message: "Eine Materialkiste hat keine Betriebsstunden.", path: ["stundenPflicht"] });
export type PlanEingabe = z.input<typeof planEingabe>;

const takt = z.object({ monate, stunden: intervallStunden }).refine(...EINER).nullable();

/** Wo ein Gerät von seinem Wartungsplan abweicht. Ein fehlender Teil bleibt, wie er ist; sonst gilt er ganz. */
export const geraetPlanEingabe = z.object({
  /** Schritte des Plans: abgewählt, oder mit eigenem Intervall. Was hier fehlt, gilt wie im Plan. */
  schritte: z.array(z.object({ id: idSchema, an: z.boolean(), eigenes: takt.default(null), seit: tag.nullable().optional() }))
    .max(SCHRITTE_MAX).refine(einmalig("id"), "Jeder Schritt nur einmal.").optional(),
  /** Schritte nur für dieses Gerät. */
  eigene: schritte.optional(),
  /** Prüfungen, die jemand anderes macht: abgewählt, zusätzlich oder mit eigenem Intervall. */
  pruefungen: z.array(z.object({ id: idSchema, an: z.boolean(), eigenes: takt.default(null) })).max(40)
    .refine(einmalig("id"), "Jede Prüfung nur einmal.").optional(),
});
export type GeraetPlanEingabe = z.input<typeof geraetPlanEingabe>;

/** Die Inhaltsliste einer Materialkiste, ganz (IDA-335): Reihenfolge wie übergeben. */
export const inhaltEingabe = z.array(z.object({
  id: idSchema.nullable(),
  text: pflicht(PUNKT_MAX, "Was liegt in der Kiste?"),
  soll: z.number({ message: "Bitte eine Menge angeben." }).int("Bitte eine ganze Zahl.").min(1, "Mindestens 1.").max(SOLL_MAX),
  bemerkung: frei(KURZ_MAX),
})).max(INHALT_MAX, `Höchstens ${INHALT_MAX} Positionen.`);
export type InhaltEingabe = z.infer<typeof inhaltEingabe>;

export const gruppeEingabe = z.object({
  name: pflicht(40, "Bitte einen Namen angeben."),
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
    punktId: idSchema, ok: z.boolean(), text: frei(NOTIZ_MAX),
    /** „Heute nicht“ (IDA-520): der Schritt bleibt fällig. */
    spaeter: z.boolean().optional(),
    /** Nur beim Durchzählen: Soll-Menge, Wortlaut und Bemerkung der Position, gegen die gezählt wurde (IDA-335). */
    soll: z.number().int().min(1).max(SOLL_MAX).optional(),
    punkt: z.string().max(PUNKT_MAX).optional(),
    hinweis: z.string().max(KURZ_MAX).optional(),
    /** Nur beim Durchzählen: so viele dieser Position sind gerade unterwegs (IDA-372); fehlt = 0. */
    unterwegs: z.number().int().min(0).max(SOLL_MAX).optional(),
  })).max(SCHRITTE_MAX * 2)
    .refine(einmalig("punktId"), "Jeder Schritt nur einmal."),
  ergebnis: z.enum(["ok", "mangel", "defekt"]),
  notiz: frei(NOTIZ_MAX),
  /** Entnahme-ID der offenen ganzen Entnahme: dieses Durchzählen legt die Kiste zurück (IDA-372). */
  rueckgabe: idSchema.optional(),
});
export type PruefungEingabe = z.infer<typeof pruefungEingabe>;

/** „Wird eingesetzt“ bzw. „Zurück“ (IDA-369). */
export const anlassEingabe = z.enum(["einsatz", "rueckkehr"]);

export const mangelEingabe = z.object({
  text: pflicht(NOTIZ_MAX, "Bitte kurz beschreiben, was los ist."),
  einsatzbereit: z.boolean(),
  /** Nur ohne Anmeldung: wer meldet, freiwillig (IDA-337). */
  name: z.string().trim().max(NAME_MAX).default(""),
});

/** Titel einer Unterlage am Gerät (IDA-300), z. B. „Kurzanleitung“. */
export const unterlageTitel = pflicht(KURZ_MAX, "Bitte die Unterlage benennen.");
/** Höchstens so viele Unterlagen je Gerät. */
export const UNTERLAGEN_MAX = 12;

/** Erste Meldung je Feld aus einem Zod-Fehler. */
export function feldFehlerAus(fehler: z.ZodError): Record<string, string> {
  const ergebnis: Record<string, string> = {};
  for (const p of fehler.issues) {
    const feld = p.path.join(".") || "_";
    if (!(feld in ergebnis)) ergebnis[feld] = p.message;
  }
  return ergebnis;
}

/** Eine Entnahme aus einer Kiste (IDA-372); `sendung` macht sie idempotent. */
export const entnahmeEingabe = z.object({
  sendung: idSchema,
  ganz: z.boolean(),
  zweck: frei(KURZ_MAX).default(""),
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
