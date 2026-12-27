/**
 * DIE EINE FUNKTION, DIE DAS MODUL FAHRZEUGE FÜR ANDERE MODULE VERÖFFENTLICHT (Epic IDA-254: Einsatzbuch,
 * Lagerbuch und Funkgeräte gleichen ihre Fahrzeuge damit ab).
 *
 * Modul-Interna sind kein API (`docs/design/README.md`, „Die Regel für `src/core`“): ein anderes Modul
 * liest weder diese Datenbank noch ihr Schema, sondern nur, was hier herausgegeben wird — dieselbe Bauform
 * wie `helfer/_lib/bereitstellung.ts`.
 *
 * Herausgegeben werden ALLE Fahrzeuge, auch die deaktivierten, mit ihrem Status: ein Empfänger muss
 * unterscheiden können, ob ein Fahrzeug außer Dienst ist (bei sich deaktivieren) oder es nie gab. Ein gelöschtes
 * (`loescheFahrzeug`) kommt als außer Dienst. Die `bemerkung` bleibt hier — eine Notiz der Verwaltung, kein Stammdatum.
 *
 * Wer hier ein Feld ergänzt, prüft zuerst, ob ein Empfänger es wirklich braucht; `bereitstellung.test.ts`
 * hält die Feldliste fest.
 *
 * IDA-449: der einzige Weg, auf dem ein anderes Modul hier SCHREIBT, ist der Kilometerstand aus dem
 * Lagerbuch-Check (`kilometerAusCheck`). Er geht durch dieselbe Regel wie die Eingabe in der Akte
 * (`trageKilometerEin`: nie rückwärts, nie beim Anhänger).
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, type FahrzeugeDb } from "../_db/client";
import { fahrzeugakte, quellzuordnung, stammfahrzeug } from "../_db/schema";
import { KeinKilometerstand, KilometerRueckwaerts, trageKilometerEin } from "./akte/daten";
import { heute } from "./akte/heute";
import { NichtGefunden } from "./daten";
import type { Art } from "./eingabe";

export interface BereitgestelltesFahrzeug {
  id: string;
  art: Art;
  typ: string;
  funkrufname: string;
  funkkenner: string | null;
  kennzeichen: string | null;
  standort: string;
  aktiv: boolean;
}

export interface Fahrzeugbereitstellung {
  fahrzeuge: BereitgestelltesFahrzeug[];
  /** Zeitpunkt der letzten Änderung am Bestand (ISO), `null` solange er leer ist. */
  stand: string | null;
}

export function bereitgestellteFahrzeuge(db: FahrzeugeDb = getDb()): Fahrzeugbereitstellung {
  const fahrzeuge = db.select({
    id: stammfahrzeug.id, art: stammfahrzeug.art, typ: stammfahrzeug.typ, funkrufname: stammfahrzeug.funkrufname,
    funkkenner: stammfahrzeug.funkkenner, kennzeichen: stammfahrzeug.kennzeichen, standort: stammfahrzeug.standort,
    aktiv: stammfahrzeug.aktiv, geloeschtAm: stammfahrzeug.geloeschtAm,
  }).from(stammfahrzeug).all().map(({ geloeschtAm, ...f }) => ({ ...f, aktiv: f.aktiv && geloeschtAm === null }));
  const juengste = db.select({ am: stammfahrzeug.aktualisiertAm }).from(stammfahrzeug).orderBy(desc(stammfahrzeug.aktualisiertAm)).limit(1).get();
  return { fahrzeuge, stand: juengste?.am.toISOString() ?? null };
}

/**
 * Der kurze Name eines Fahrzeugs in den Apps, die nur einen Namen führen (Lagerbuch-Einheit, Ort eines
 * Funkgeräts): Typ und Funkkenner, ohne Funkkenner der Funkrufname. EINE Regel für alle Empfänger —
 * wer sie ändert, benennt beim nächsten Abgleich überall gleich um.
 */
export function kurzname(s: Pick<BereitgestelltesFahrzeug, "typ" | "funkkenner" | "funkrufname">): string {
  return s.funkkenner ? `${s.typ} ${s.funkkenner}` : s.funkrufname;
}

/** Die Apps, deren Fahrzeugzeilen der Erstimport zuordnet. */
export type Fahrzeugquelle = "einsatzbuch" | "lagerbuch" | "funkgeraete";

/**
 * Die Entscheidungen des Erstimports für EINE App: je eigener Zeilen-ID (beim Funkgerät: der Ort) die ID
 * des Stammfahrzeugs, oder `null` für „kein Fahrzeug“. Eine Zeile, die fehlt, ist noch nicht entschieden.
 */
export function zuordnungenFuer(quelle: Fahrzeugquelle, db: FahrzeugeDb = getDb()): Record<string, string | null> {
  const zeilen = db.select({ quellId: quellzuordnung.quellId, stammId: quellzuordnung.stammId })
    .from(quellzuordnung).where(eq(quellzuordnung.quelle, quelle)).all();
  return Object.fromEntries(zeilen.map((z) => [z.quellId, z.stammId]));
}

/**
 * IDA-449 — was der Lagerbuch-Check über ein Stammfahrzeug wissen muss: ob es ein Anhänger ist (kürzere
 * Liste, kein Kilometerstand) und welchen Kilometerstand die Akte kennt (Rückfrage bei einer kleineren
 * Zahl). `null`, wenn es das Fahrzeug nicht gibt.
 */
export interface FahrzeugFuerCheck {
  art: Art;
  /** Der Kilometerstand der Akte, `null` = nicht erfasst. */
  km: number | null;
}

export function fahrzeugFuerCheck(stammId: string, db: FahrzeugeDb = getDb()): FahrzeugFuerCheck | null {
  const f = db.select({ art: stammfahrzeug.art, km: fahrzeugakte.km }).from(stammfahrzeug)
    .leftJoin(fahrzeugakte, eq(fahrzeugakte.stammId, stammfahrzeug.id))
    .where(and(eq(stammfahrzeug.id, stammId), isNull(stammfahrzeug.geloeschtAm))).get();
  return f ? { art: f.art, km: f.km ?? null } : null;
}

/**
 * Wie ein Kilometerstand aus dem Check ankam: `uebernommen` in die Akte (Ablesetag heute), `niedriger`
 * als der Stand der Akte (die Akte bleibt), `anhaenger` (führt keinen) oder `unbekannt` (das Fahrzeug gibt
 * es nicht mehr).
 */
export type KilometerUebernahme = "uebernommen" | "niedriger" | "anhaenger" | "unbekannt";

/**
 * IDA-449 — der Kilometerstand aus dem Lagerbuch-Check in die Fahrzeugakte. Wirft nie für einen
 * erwartbaren Fall: der Check ist zu diesem Zeitpunkt schon gebucht, ein abgelehnter Stand darf ihn
 * nicht kosten.
 */
export function kilometerAusCheck(stammId: string, km: number, db: FahrzeugeDb = getDb()): KilometerUebernahme {
  try {
    trageKilometerEin(db, stammId, { km }, heute());
    return "uebernommen";
  } catch (e) {
    if (e instanceof KilometerRueckwaerts) return "niedriger";
    if (e instanceof KeinKilometerstand) return "anhaenger";
    if (e instanceof NichtGefunden) return "unbekannt";
    throw e;
  }
}
