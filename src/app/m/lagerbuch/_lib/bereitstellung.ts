/**
 * WAS DAS LAGERBUCH FÜR ANDERE MODULE VERÖFFENTLICHT (IDA-477): seine Geräte, damit die Gerätewartung sie
 * ohne doppelte Pflege prüfen kann. Dieselbe Bauform wie `fahrzeuge/_lib/bereitstellung.ts` — ein anderes
 * Modul liest weder diese Datenbank noch ihr Schema, sondern nur, was hier herausgegeben wird.
 *
 * Herausgegeben werden ALLE Geräte, BZ-Geräte und Sauerstoffflaschen (IDA-559), auch die deaktivierten: der Empfänger muss unterscheiden können, ob ein
 * Gerät ausgemustert ist (bei sich ausmustern) oder es nie gab. Barcode, Anmerkung, Selbsttest und Pflichtgerät
 * bleiben hier — sie gehören zum Fahrzeug-Check, nicht zur Prüffrist.
 *
 * Ein anderes Modul SCHREIBT hier nur zweierlei, beides aus der Gerätewartung: die MTK-Frist (`mtkAusWartung`)
 * und eine fehlende HiOrg-ID beim Bestätigen (`hiorgIdAusWartung`). Wer hier ein Feld ergänzt, prüft zuerst, ob ein Empfänger es braucht;
 * `bereitstellung.test.ts` hält die Feldliste fest.
 */
import { and, eq, ne, or, isNull } from "drizzle-orm";
import { getDb, type DB } from "../_db/client";
import { bzGeraete, geraete, lagerorte, o2Flaschen, tokens } from "../_db/schema";
import { reichweiteAus, type Reichweite } from "./helferBereich";
import { istLagerSchrank } from "./lesepfade/orte";
import { kartenEtikett } from "./zugangHerkunft";
import { ENTNAHMEBOX_ID, istEchterKalendertag, TAG_REGEX } from "./konstanten";

/**
 * Die drei Bestände haben je eine eigene Tabelle, ihre IDs sind also nur dort eindeutig. Nach außen tragen BZ-Geräte
 * und Flaschen deshalb einen Vorsatz; `:` kommt in keiner nanoid vor. Geräte behalten ihre nackte ID (Verknüpfungen von früher).
 */
export const VORSATZ = { geraete: "", bz: "bz:", sauerstoff: "o2:" } as const;
export type Bestand = keyof typeof VORSATZ;

export interface BereitgestelltesGeraet {
  /** Mit `VORSATZ` des Bestands. */
  id: string;
  /** Die Herkunft: `medizin` und `objekt` aus `geraete`, sonst der eigene Bestand. */
  typ: "medizin" | "objekt" | "bz" | "sauerstoff";
  name: string;
  /** Die Einheit, auf der es steht: das Fahrzeug, die Tasche oder das Lager (bei einem Schrank dessen Lager). */
  einheit: {
    name: string;
    /** `fahrzeug` auch bei einer Tasche — sie fährt mit wie ein Fahrzeug. */
    typ: "lager" | "fahrzeug";
    /** Das Stammfahrzeug der Fahrzeugverwaltung, wenn die Einheit eines ist. */
    fahrzeugId: string | null;
  };
  /** Das Fach auf der Einheit; `null` im Lager oder wenn keins angegeben ist. */
  fachLabel: string | null;
  /** Die Nummer in HiOrg (IDA-541); `null`, wenn keine eingetragen ist. */
  hiorgId: string | null;
  /** Ausgemustert heißt: das Gerät selbst oder seine Einheit ist nicht mehr im Dienst. */
  aktiv: boolean;
  /** `JJJJ-MM-TT`, nur bei Medizingeräten. */
  mtkFaellig: string | null;
}

export function bereitgestellteGeraete(db: DB = getDb()): BereitgestelltesGeraet[] {
  const orte = new Map(db.select({
    id: lagerorte.id, name: lagerorte.name, typ: lagerorte.typ, aktiv: lagerorte.aktiv, parentId: lagerorte.parentId,
    einheitenart: lagerorte.einheitenart, stammId: lagerorte.stammId,
  }).from(lagerorte).all().map((o) => [o.id, o]));
  // Ein Schrank gehört zu seinem Lager; die Einheit ist der oberste Ort.
  const einheitVon = (id: string) => {
    let o = orte.get(id);
    for (let tiefe = 0; o?.parentId && tiefe < 8; tiefe++) o = orte.get(o.parentId) ?? o;
    return o;
  };
  const zeilen = [
    ...db.select().from(geraete).all(),
    ...db.select().from(bzGeraete).all().map((g) => ({ ...g, id: VORSATZ.bz + g.id, typ: "bz" as const, mtkFaellig: null })),
    ...db.select().from(o2Flaschen).all().map((g) => ({ ...g, id: VORSATZ.sauerstoff + g.id, typ: "sauerstoff" as const, hiorgId: null, mtkFaellig: null })),
  ];
  return zeilen.map((g) => {
    const o = einheitVon(g.lagerortId);
    const typ = o?.typ === "fahrzeug" ? "fahrzeug" : "lager";
    return {
      id: g.id, typ: g.typ, name: g.name,
      einheit: {
        name: o?.name ?? "",
        typ,
        fahrzeugId: typ === "fahrzeug" && o?.einheitenart === "fahrzeug" ? o.stammId ?? null : null,
      },
      fachLabel: typ === "fahrzeug" ? g.fachLabel : null,
      hiorgId: g.hiorgId,
      aktiv: g.aktiv && (o?.aktiv ?? false) && g.lagerortId !== ENTNAHMEBOX_ID,
      mtkFaellig: g.typ === "medizin" ? g.mtkFaellig : null,
    };
  });
}

/**
 * Gilt diese Zugangskarte noch (IDA-516)? Die Fahrzeugverwaltung fragt das bei jedem Zugriff einer Sitzung, die mit
 * einer Karte herüberging; eine gesperrte oder gelöschte Karte beendet sie. Kein Code, kein Name, nur ja oder nein.
 */
export function karteAktiv(karteId: string, db: DB = getDb()): boolean {
  return db.select({ aktiv: tokens.aktiv }).from(tokens).where(eq(tokens.id, karteId)).get()?.aktiv === true;
}

/**
 * Was die Kopfzeile und die Reiter des Helferwegs von dieser Karte zeigen. „Mangel melden“ und „Technik prüfen“ am
 * Fahrzeug liegen in der Fahrzeugverwaltung, stehen aber im selben Rahmen (IDA-534, `_ui/HelferRahmen.tsx`).
 */
export function kartenKopf(karteId: string, db: DB = getDb()): { etikett: string; reichweite: Reichweite } | null {
  const k = db.select({ label: tokens.label, ortId: tokens.ortId }).from(tokens).where(eq(tokens.id, karteId)).get();
  return k ? { etikett: kartenEtikett(k.label), reichweite: reichweiteAus(k.ortId, istLagerSchrank(db, k.ortId)) } : null;
}

/**
 * Die MTK-Frist eines Medizingeräts aus der Gerätewartung übernehmen (IDA-477): sie wird dort geführt und nur
 * hierher gespiegelt, damit Fahrzeug-Check und „Was steht an“ des Lagerbuchs sie weiter sehen. Schreibt nur, wenn
 * sich etwas ändert; liefert, ob es geschrieben hat.
 */
export function mtkAusWartung(geraetId: string, faellig: string, db: DB = getDb()): boolean {
  if (!TAG_REGEX.test(faellig) || !istEchterKalendertag(faellig)) throw new Error(`MTK-Frist ungültig: ${faellig}`);
  const r = db.update(geraete).set({ mtkFaellig: faellig })
    .where(and(eq(geraete.id, geraetId), eq(geraete.typ, "medizin"), or(isNull(geraete.mtkFaellig), ne(geraete.mtkFaellig, faellig))))
    .run();
  return r.changes > 0;
}

/** Die HiOrg-ID, die die Wartung beim Bestätigen nachträgt (IDA-559). Eine schon eingetragene Nummer bleibt; Flaschen haben keine. */
export function hiorgIdAusWartung(id: string, hiorgId: string, db: DB = getDb()): void {
  if (id.startsWith(VORSATZ.sauerstoff)) throw new Error("Eine Sauerstoffflasche hat keine HiOrg-ID.");
  const bz = id.startsWith(VORSATZ.bz);
  const tabelle = bz ? bzGeraete : geraete;
  db.update(tabelle).set({ hiorgId })
    .where(and(eq(tabelle.id, bz ? id.slice(VORSATZ.bz.length) : id), or(isNull(tabelle.hiorgId), eq(tabelle.hiorgId, "")))).run();
}
