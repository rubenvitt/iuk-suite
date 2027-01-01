/**
 * Geraete (medizin/objekt). Kein "use client", kein Icon-Import.
 *
 * DER CHIP KOMMT SERVERSEITIG MIT. `geraetFaelligChip` (T39) liefert reinen Text
 * plus Tonname; ihn erst in einer Client-Insel zu rufen hiesse, `DatumFaelligkeit`
 * durch den RSC-Payload zu schicken UND die Textregel zu duplizieren.
 *
 * ⚠️ BEI `typ = "objekt"` OHNE Ablaufdatum ist `chip` NULL (§5.10): das
 * Ablaufdatum ist dort optional, und ein grauer Chip an jedem Spineboard waere
 * Grundrauschen. Bei `medizin` gibt es IMMER einen — auch ohne Datum, dann grau.
 *
 * DIE TYP-TRENNUNG IST EINE SCHREIB-INVARIANTE (`geraete.ts:39-42` haelt
 * typ-fremde Felder auf null) — aber ein Altdatensatz kann beides tragen.
 * `geraetFaelligkeit` liest NUR das zum Typ passende Feld; diese Datei reicht
 * BEIDE Rohfelder durch, damit das Formular sie zeigen kann.
 *
 * ⚠️ NIMMT `Leser`, NICHT `DB` (Festlegung H11): dieser Pfad ruft
 * `quelleAufloeser` NICHT und kann deshalb auch innerhalb einer Transaktion
 * laufen.
 */
import { eq } from "drizzle-orm";
import { geraete, lagerorte } from "../../_db/schema";
import { geraetFaelligkeit, type DatumFaelligkeit, type GeraetTyp } from "../domain/geraet";
import { geraetFaelligChip, type FaelligChip } from "../format";
import { type StandortAngabe } from "../konstanten";
import type { Leser } from "./bestand";
import { laufwegFolgeMitPlan } from "../domain/laufweg";
import { lagenFuerEinheit } from "./fachplaene";

/**
 * DRK-309: Standorte samt Art — die Uebersichten benennen sie, nicht nur die
 * Wahl daneben. Der Rueckfall traegt `typ: "lager"`, damit ein geloeschter
 * Standort „Lager" sagt statt „nicht zugeordnet": offen ist die Art nur da,
 * wo es eine Einheit GIBT.
 */
const STANDORT_UNBEKANNT: StandortAngabe = {
  name: "–", typ: "lager", kennung: null, einheitenart: null,
};

function standorte(db: Leser): Map<string, StandortAngabe> {
  return new Map(db.select().from(lagerorte).all().map((l) => [l.id, {
    name: l.name, typ: l.typ, kennung: l.kennung, einheitenart: l.einheitenart,
  }]));
}

export type GeraetZeile = {
  id: string; typ: GeraetTyp; name: string; barcode: string | null;
  /** IDA-541. */
  hiorgId: string | null;
  lagerortId: string; lagerortName: string;
  /** DRK-309: Der Standort wird BENANNT, nicht nur genannt — `standortZeile`. */
  lagerortStandort: StandortAngabe;
  anmerkung: string | null;
  mtkFaellig: string | null; beschreibung: string | null; ablaufdatum: string | null;
  aktiv: boolean;
  /** IDA-411: der Fahrzeug-Check fragt nach dem Selbsttest. */
  selbsttest: boolean;
  /** IDA-441: das Fach auf der Einheit; `null` nur bei Altdaten. */
  fachLabel: string | null;
  /** IDA-447: im Kurzcheck jedes Mal dran (Pflichtgerät). */
  immerPruefen: boolean;
  faelligkeit: DatumFaelligkeit;
  /** ⚠️ `null` bei typ='objekt' ohne Ablaufdatum — dann gibt es KEINEN Chip. */
  chip: FaelligChip | null;
};

function toZeile(
  g: typeof geraete.$inferSelect, standort: StandortAngabe, now: Date,
): GeraetZeile {
  const f = geraetFaelligkeit(g, now);
  return {
    id: g.id, typ: g.typ, name: g.name, barcode: g.barcode, hiorgId: g.hiorgId,
    lagerortId: g.lagerortId, lagerortName: standort.name,
    lagerortStandort: standort, anmerkung: g.anmerkung,
    mtkFaellig: g.mtkFaellig, beschreibung: g.beschreibung, ablaufdatum: g.ablaufdatum,
    aktiv: g.aktiv, selbsttest: g.selbsttest, fachLabel: g.fachLabel,
    immerPruefen: g.immerPruefen, faelligkeit: f, chip: geraetFaelligChip(g.typ, f),
  };
}

export function geraeteUebersicht(db: Leser, now: Date = new Date()): GeraetZeile[] {
  const stamm = standorte(db);
  return db.select().from(geraete).all()
    .map((g) => toZeile(g, stamm.get(g.lagerortId) ?? STANDORT_UNBEKANNT, now))
    .sort((a, b) =>
      Number(b.aktiv) - Number(a.aktiv) ||
      a.typ.localeCompare(b.typ) ||
      a.name.localeCompare(b.name));
}

/** Aktive Geraete an einem Standort — fuer den Fahrzeug-Check und die
 *  Fahrzeug-Detailseite. */
export function geraeteFuerLagerort(
  db: Leser, lagerortId: string, now: Date = new Date(),
): GeraetZeile[] {
  const l = db.select().from(lagerorte).where(eq(lagerorte.id, lagerortId)).get();
  const standort: StandortAngabe = l
    ? { name: l.name, typ: l.typ, kennung: l.kennung, einheitenart: l.einheitenart }
    : STANDORT_UNBEKANNT;
  const laufweg = laufwegFolgeMitPlan(lagenFuerEinheit(db, lagerortId));
  return db.select().from(geraete).where(eq(geraete.lagerortId, lagerortId)).all()
    .filter((g) => g.aktiv)
    .map((g) => toZeile(g, standort, now))
    // IDA-441: im Laufweg, damit der Geräteschritt niemanden zweimal ums Fahrzeug schickt; im
    // Fach (und ohne Fachplan überhaupt) wie bisher nach Typ und Name.
    .sort((a, b) => laufweg(a.fachLabel, b.fachLabel) || a.typ.localeCompare(b.typ) || a.name.localeCompare(b.name));
}

export type GeraetDetail = {
  geraet: typeof geraete.$inferSelect;
  lagerortName: string;
  /**
   * ⚠️ DIE VOLLE STANDORTANGABE, NICHT NUR DER NAME (DRK-309, Reviewrunde 15).
   * Die Uebersicht daneben nennt die Art seit Runde 14 — wer von dort auf eine
   * Zeile tippt, landet hier und verlor sie wieder. Die Detailseite ist
   * zugleich der Ort, an den ein Lesezeichen oder ein Link fuehrt; dort gab es
   * die Uebersichtszeile nie zu sehen.
   */
  lagerortStandort: StandortAngabe;

  faelligkeit: DatumFaelligkeit;
  chip: FaelligChip | null;
};

export function geraetById(
  db: Leser, id: string, now: Date = new Date(),
): GeraetDetail | null {
  const g = db.select().from(geraete).where(eq(geraete.id, id)).get();
  if (!g) return null;
  const l = db.select().from(lagerorte).where(eq(lagerorte.id, g.lagerortId)).get();
  const lagerortStandort: StandortAngabe = l
    ? { name: l.name, typ: l.typ, kennung: l.kennung, einheitenart: l.einheitenart }
    : STANDORT_UNBEKANNT;
  const f = geraetFaelligkeit(g, now);
  return {
    geraet: g, lagerortName: lagerortStandort.name, lagerortStandort,
    faelligkeit: f, chip: geraetFaelligChip(g.typ, f),
  };
}

/** BYTE-EXAKTE Suche — Barcodes stehen physisch am Geraet, oft
 *  herstellergedruckt, und werden nicht normalisiert (Teil 1, T7). */
export function geraetByBarcode(db: Leser, barcode: string): { id: string } | null {
  const g = db.select().from(geraete).where(eq(geraete.barcode, barcode)).get();
  return g ? { id: g.id } : null;
}
