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
 * IDA-490: kein anderes Modul schreibt hier. Der Kilometerstand und die Mängel kommen aus dem Technischen
 * Check dieses Moduls; das Lagerbuch reicht nur noch hinüber (`technikUebergang`).
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, type FahrzeugeDb } from "../_db/client";
import { quellzuordnung, stammfahrzeug } from "../_db/schema";
import type { Art } from "./eingabe";
import { bekannteMeldungen, fahrzeugDa } from "./technik/check";
import { stelleUebergangAus } from "./technik/sitzung";
import { ANZEIGE_WORT, istEinsatzStatus, type EinsatzAnzeige } from "./technik/typen";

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
 * IDA-490 — DER ÜBERGANG IN DEN TECHNISCHEN CHECK. Das Lagerbuch ruft das nach dem Fahrzeug-QR, wenn die Einheit
 * mit einem Stammfahrzeug verknüpft ist, und leitet auf `<Host von fahrzeuge>/technik/uebergang?u=<Token>`
 * weiter. Das Token gilt zwei Minuten, trägt das Fahrzeug und die Herkunft (Beschriftung der Lagerbuch-Karte) und
 * öffnet dort eine Sitzung für genau dieses Fahrzeug. `null`, wenn es das Fahrzeug nicht (mehr) gibt.
 */
export async function technikUebergang(
  stammId: string, quelle: string, db: FahrzeugeDb = getDb(), mehr: { umfang?: "check" | "melden"; einheit?: string; karte?: string; bis?: number } = {},
): Promise<string | null> {
  if (!fahrzeugDa(db, stammId)) return null;
  return stelleUebergangAus({ stammId, quelle, ...mehr });
}

/** Der Pfad auf dem Host von fahrzeuge, auf den der Übergang führt: in den Check oder zu „Mangel melden“. */
export const technikUebergangPfad = (token: string, ziel: "check" | "melden" = "check"): string =>
  `/technik/uebergang?${new URLSearchParams({ u: token, ...(ziel === "melden" ? { ziel } : {}) })}`;

/**
 * IDA-490 — die Einsatzbereitschaft eines Fahrzeugs für den Kopf der Auswahl nach dem Fahrzeug-QR im Lagerbuch:
 * Status (die Werkstatt geht vor), sein Wort („nicht einsatzbereit“) und wie viele Meldungen nicht erledigt sind. `null`, wenn es das
 * Fahrzeug nicht (mehr) gibt.
 */
export function einsatzbereitschaft(stammId: string, db: FahrzeugeDb = getDb()): { status: EinsatzAnzeige; wort: string; offen: number } | null {
  const f = db.select({ status: stammfahrzeug.einsatzStatus, werkstatt: stammfahrzeug.werkstattSeit }).from(stammfahrzeug)
    .where(and(eq(stammfahrzeug.id, stammId), isNull(stammfahrzeug.geloeschtAm))).get();
  if (!f || !istEinsatzStatus(f.status)) return null;
  const status = f.werkstatt ? "werkstatt" : f.status;
  return { status, wort: ANZEIGE_WORT[status], offen: bekannteMeldungen(db, stammId).length };
}
