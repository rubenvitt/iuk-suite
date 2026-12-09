/**
 * IDA-450 — DIE LAGER: Handlager und Bund-Lager. Kein "use client", kein Icon-Import.
 *
 * Ein Lager ist eine Wurzel in `lagerorte` (`parent_id IS NULL`, `typ = "lager"`) samt seinen
 * Schränken. Welche Wurzeln Lager sind, sagt `LAGER_IDS` (`_lib/konstanten.ts`) — nicht jede
 * Wurzel vom Typ `lager` ist eins (die Entnahmebox ist keins).
 *
 * Eine Einheit wird aus genau einem Lager nachgefüllt (`lagerorte.versorgungslager_id`, `null` =
 * Handlager). Was schon von früher auf ihr liegt, bleibt und wird verbraucht (Entscheidung
 * 05.12.2026): der Bestand einer Einheit kennt seine Herkunft nicht, nur der nächste Nachschub
 * kommt aus ihrem Lager.
 */
import { eq } from "drizzle-orm";
import { artikel, lagerArtikel, lagerorte, tokens } from "../../_db/schema";
import {
  BUNDLAGER_NAME, HANDLAGER_ID, HANDLAGER_NAME, LAGER_IDS, istLagerId, type LagerId,
} from "../konstanten";
import type { EntnahmeZiel } from "../entnahmeZiel";
import type { HelferZugang } from "../helferZugang";
import type { Leser } from "./bestand";
import { lagerVonOrt } from "./orte";

export type LagerZeile = { id: LagerId; name: string };

/** Was ein Artikel in einem Lager trägt. Für den Handlager aus `artikel`, sonst aus `lager_artikel`. */
export type LagerArtikelDaten = { fach: string; mindestbestand: number; bestelltAt: Date | null };

const OHNE_DATEN: LagerArtikelDaten = { fach: "", mindestbestand: 0, bestelltAt: null };

/** Die Rückfallnamen, wenn die Zeile fehlt (eine Datenbank vor 0035 hat kein Bund-Lager). */
function rueckfallName(id: LagerId): string {
  return id === HANDLAGER_ID ? HANDLAGER_NAME : BUNDLAGER_NAME;
}

/**
 * Die Lager, die es in dieser Datenbank gibt, Handlager zuerst. Der Name kommt aus der Zeile —
 * die Verwaltung darf ihn ändern wie jeden Ortsnamen.
 */
export function lagerListe(db: Leser): LagerZeile[] {
  const zeilen = new Map(
    db.select({ id: lagerorte.id, name: lagerorte.name }).from(lagerorte).all()
      .filter((o) => istLagerId(o.id))
      .map((o) => [o.id, o.name]),
  );
  return LAGER_IDS.filter((id) => id === HANDLAGER_ID || zeilen.has(id))
    .map((id) => ({ id, name: zeilen.get(id) ?? rueckfallName(id) }));
}

/** Das Lager mit dieser Id, oder `null`, wenn die Id keins ist — für Eingaben aus der Adresse. */
export function lagerAus(db: Leser, id: string | null | undefined): LagerZeile | null {
  return lagerListe(db).find((l) => l.id === id) ?? null;
}

/**
 * AUS WELCHEM LAGER WIRD DIESE EINHEIT NACHGEFÜLLT?
 *
 * ⚠️ JEDER UNBEKANNTE WERT HEISST HANDLAGER, nie „keins": ein Wert, der auf eine gelöschte oder
 * fremde Zeile zeigt, darf den Check nicht ohne Quelle lassen. Der Handlager ist das Verhalten
 * vor IDA-450 und damit der einzige Rückfall, der nichts behauptet.
 */
export function versorgungslager(db: Leser, einheitId: string): LagerZeile {
  const zeile = db.select({ v: lagerorte.versorgungslagerId }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  return lagerAus(db, zeile?.v) ?? lagerAus(db, HANDLAGER_ID)!;
}

/** Das Versorgungslager jeder Einheit, als Id — für Listen ohne eine Abfrage je Zeile. */
export function versorgungslagerJeEinheit(db: Leser): Map<string, LagerId> {
  const vorhanden = new Set(lagerListe(db).map((l) => l.id));
  return new Map(
    db.select({ id: lagerorte.id, v: lagerorte.versorgungslagerId, typ: lagerorte.typ })
      .from(lagerorte).all()
      .filter((o) => o.typ === "fahrzeug")
      .map((o) => [o.id, istLagerId(o.v) && vorhanden.has(o.v) ? o.v : HANDLAGER_ID]),
  );
}

/**
 * Fach, Mindestmenge und „bestellt" jedes Artikels in diesem Lager. Ein Artikel ohne Zeile in
 * `lager_artikel` fehlt in der Karte; Leser nehmen dann `lagerArtikelVon` mit dem Rückfall.
 */
export function lagerArtikelDaten(db: Leser, lagerId: LagerId): Map<string, LagerArtikelDaten> {
  if (lagerId === HANDLAGER_ID) {
    return new Map(db.select({
      id: artikel.id, fach: artikel.fach, mindestbestand: artikel.mindestbestand,
      bestelltAt: artikel.bestelltAt,
    }).from(artikel).all().map((a) => [a.id, {
      fach: a.fach, mindestbestand: a.mindestbestand, bestelltAt: a.bestelltAt,
    }]));
  }
  return new Map(db.select().from(lagerArtikel).where(eq(lagerArtikel.lagerId, lagerId)).all()
    .map((z) => [z.artikelId, { fach: z.fach, mindestbestand: z.mindestbestand, bestelltAt: z.bestelltAt }]));
}

/** Der Eintrag eines Artikels aus `lagerArtikelDaten`, mit „kein Fach, Mindestmenge 0" als Rückfall. */
export function lagerArtikelVon(
  daten: Map<string, LagerArtikelDaten>, artikelId: string,
): LagerArtikelDaten {
  return daten.get(artikelId) ?? OHNE_DATEN;
}

/**
 * IDA-456 — AUS WELCHEM LAGER NIMMT EIN GRIFF AM REGAL?
 *
 * Zuerst der gescannte Schrank, dann der Ort des Kärtchens (Code am Lager oder an einem seiner
 * Schränke): wer davor steht, nimmt von dort, auch wenn die Einheit sonst aus dem anderen Lager
 * versorgt wird. Ohne Regalbezug (Konto, Kärtchen ohne Ort) das Versorgungslager der gewählten
 * Einheit, bei Verbrauch der Handlager.
 */
export function entnahmeLager(
  db: Leser,
  a: { schrankId: string | null; zugang: HelferZugang; ziel: EntnahmeZiel | null },
): LagerZeile {
  const kartenOrt = a.zugang.herkunft === "token"
    ? db.select({ ortId: tokens.ortId }).from(tokens).where(eq(tokens.id, a.zugang.tokenId)).get()?.ortId
    : null;
  const regal = (a.schrankId && lagerVonOrt(db, a.schrankId)) || (kartenOrt && lagerVonOrt(db, kartenOrt));
  if (regal) return lagerAus(db, regal) ?? lagerAus(db, HANDLAGER_ID)!;
  if (a.ziel?.art === "fahrzeug") return versorgungslager(db, a.ziel.lagerortId);
  return lagerAus(db, HANDLAGER_ID)!;
}
