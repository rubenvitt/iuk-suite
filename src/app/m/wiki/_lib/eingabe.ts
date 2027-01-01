/**
 * Eingaben des Wikis mit ihren Grenzen, geprüft auf dem Server (Vorgänge). Die Formulare lesen die Grenzen mit —
 * deshalb ohne `"use client"` (Falle 6).
 */
import { z } from "zod";
import { zodFehler } from "@/core/formular/fehler";

export const NAME_MAX = 80;
export const TITEL_MAX = 160;
export const SLUG_MAX = 80;
export const NOTIZ_MAX = 300;
/** Ein Handbuchkapitel mit Tabellen passt locker hinein; ein eingefügter Datenbank-Dump nicht. */
export const INHALT_MAX = 200_000;
export const GRUPPE_NAME_MAX = 60;
export const GRUPPEN_MAX = 30;

export const idSchema = z.string().uuid();

/** Kennungen von Wiki-Gruppen (WIKI-3); ob es sie gibt, prüft der Vorgang. */
const gruppen = z.array(idSchema).max(GRUPPEN_MAX, `Bitte höchstens ${GRUPPEN_MAX} Gruppen auswählen.`).transform((g) => [...new Set(g)]);

const lang = (feld: string, max: number) => `${feld} darf höchstens ${max} Zeichen lang sein.`;

const slug = z.string().trim().toLowerCase().min(1, "Bitte eine Adresse eingeben.").max(SLUG_MAX, lang("Die Adresse", SLUG_MAX)).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Die Adresse darf nur Kleinbuchstaben ohne Umlaute, Ziffern und Bindestriche enthalten.");

const bereichName = z.string().trim().min(1, "Bitte einen Namen eingeben.").max(NAME_MAX, lang("Der Name", NAME_MAX));

/** Ohne Angabe beginnt ein Bereich geschlossen: nur die Admins des Wikis. */
export const bereichEingabe = z.object({
  name: bereichName,
  slug: slug.optional(),
  lesenAlle: z.boolean().default(false),
  lesen: gruppen.default([]),
  schreiben: gruppen.default([]),
});
export type BereichEingabe = z.input<typeof bereichEingabe>;

/**
 * Nicht `bereichEingabe.partial()`: Zod 4 setzt dort die Vorgaben auch für fehlende Felder ein, und wer nur den Namen
 * oder nur `schreiben` ändert, leerte damit `lesen`.
 */
export const bereichAenderung = z.object({
  name: bereichName.optional(),
  slug: slug.optional(),
  lesenAlle: z.boolean().optional(),
  lesen: gruppen.optional(),
  schreiben: gruppen.optional(),
});
export type BereichAenderung = z.input<typeof bereichAenderung>;

export const seiteAnlegenEingabe = z.object({
  bereichId: idSchema,
  elternId: idSchema.nullable().default(null),
  titel: z.string().trim().min(1, "Bitte einen Titel eingeben.").max(TITEL_MAX, lang("Der Titel", TITEL_MAX)),
  inhalt: z.string().max(INHALT_MAX, "Der Text der Seite ist zu lang. Teil ihn bitte auf mehrere Seiten auf.").default(""),
  notiz: z.string().trim().max(NOTIZ_MAX, lang("Die Änderungsnotiz", NOTIZ_MAX)).default(""),
});
export type SeiteAnlegenEingabe = z.input<typeof seiteAnlegenEingabe>;

export const seiteAendernEingabe = z.object({
  /** Die Fassung, auf der die Änderung beruht (`seiten.revision` beim Lesen). */
  revision: z.number().int().min(1),
  titel: z.string().trim().min(1, "Bitte einen Titel eingeben.").max(TITEL_MAX, lang("Der Titel", TITEL_MAX)).optional(),
  inhalt: z.string().max(INHALT_MAX, "Der Text der Seite ist zu lang. Teil ihn bitte auf mehrere Seiten auf.").optional(),
  notiz: z.string().trim().max(NOTIZ_MAX, lang("Die Änderungsnotiz", NOTIZ_MAX)).default(""),
});
export type SeiteAendernEingabe = z.input<typeof seiteAendernEingabe>;

export const seiteVerschiebenEingabe = z.object({
  /** Neue Elternseite; `null` = oberste Ebene. */
  elternId: idSchema.nullable(),
  /** Anderer Bereich (Schreibrecht in beiden nötig); fehlt = bleibt. */
  bereichId: idSchema.optional(),
  /** Stelle unter den Geschwistern, ab 0; fehlt = ans Ende. */
  position: z.number().int().min(0).optional(),
});
export type SeiteVerschiebenEingabe = z.input<typeof seiteVerschiebenEingabe>;

export const gruppeEingabe = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(GRUPPE_NAME_MAX, lang("Der Name", GRUPPE_NAME_MAX)),
});

export const mitgliedEingabe = z.object({
  gruppeId: idSchema,
  nutzer: z.string().trim().min(1).max(200),
});

export const freigabeGueltigkeit = z.union([z.null(), z.literal(30), z.literal(90)]);

export const schluesselEingabe = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(NAME_MAX, lang("Der Name", NAME_MAX)),
  recht: z.enum(["lesen", "schreiben"]),
  bereichIds: z.array(idSchema).min(1, "Bitte mindestens einen Bereich wählen.").max(200).transform((b) => [...new Set(b)]),
});
export type SchluesselEingabe = z.input<typeof schluesselEingabe>;

/** Die Meldungen je Feld aus einem Zod-Fehler (erste Meldung je Pfad). */
export function feldFehlerAus(fehler: z.ZodError): Record<string, string> {
  return zodFehler(fehler) ?? {};
}

/**
 * Ein Slug aus einem Titel: klein, Umlaute ausgeschrieben, alles andere zu Bindestrichen. Dieselbe Regel wie die
 * Anker der Überschriften (`markdown/anker.ts`).
 */
export { anker as slugAus } from "./markdown/anker";
