/**
 * Was der Kurzcheck einer Einheit heute zaehlt (IDA-222).
 *
 * Sammelt je Soll-Position, wann sie zuletzt WIRKLICH gezaehlt wurde, ob seit
 * dem entnommen wurde und ob ihr Verfall naht — und laesst
 * `waehleStichprobe` daraus ziehen. IDA-457: jede Position ist Kandidat; eine
 * Plombe im selben Fach nimmt keine mehr aus (`_lib/plombe.ts`).
 */
import { and, desc, eq, isNotNull, max } from "drizzle-orm";
import { buchungen, checks } from "../../_db/schema";
import { parseCheckErgebnis } from "../checkErgebnis";
import {
  STICHPROBE_GARANTIE_TAGE, waehleGeraete, waehleStichprobe,
  type GeraeteTreffer, type StichprobenGrund,
} from "../domain/stichprobe";
import { heuteIso } from "../zeit";
import type { Leser } from "./bestand";
import { verfallFuerLagerort } from "./verfall";
import { bzSchluessel } from "../checkNutzlast";

const TAG_MS = 86_400_000;

/**
 * Wie viele Checks zurueck gelesen wird. Bei zwei Checks pro Woche ist das
 * gut ein Jahr — wer laenger nicht gezaehlt wurde, ist ohnehin ueberfaellig,
 * und „noch nie" zieht genauso zuerst.
 */
const CHECKS_ZURUECK = 120;

/**
 * Die letzte echte Zaehlung je Soll-Position.
 *
 * ⚠️ AUS DEM CHECK-NACHWEIS, NICHT AUS DEN BUCHUNGEN. Eine Korrekturbuchung
 * entsteht nur bei einer Abweichung; ein gezaehlter Artikel, der stimmte,
 * hinterlaesst im Journal nichts. Was gezaehlt wurde, steht nur in
 * `ergebnis.positionen` — seit DRK-304 sendet der Check ausschliesslich
 * gezaehlte Positionen, im Kurzcheck eben nur die gezogenen.
 */
function letzteChecks(db: Leser, fahrzeugId: string) {
  return db.select({ completedAt: checks.completedAt, ergebnis: checks.ergebnis })
    .from(checks)
    .where(and(eq(checks.fahrzeugId, fahrzeugId), isNotNull(checks.completedAt)))
    .orderBy(desc(checks.completedAt), desc(checks.id))
    .limit(CHECKS_ZURUECK)
    .all();
}

export function letzteZaehlungJePosition(db: Leser, fahrzeugId: string): Map<string, Date> {
  const zeilen = letzteChecks(db, fahrzeugId);
  const stand = new Map<string, Date>();
  for (const z of zeilen) {
    const e = parseCheckErgebnis(z.ergebnis);
    if (e.version !== 2 || !z.completedAt) continue;
    for (const p of e.positionen) {
      if (p.sollPositionId && !stand.has(p.sollPositionId)) stand.set(p.sollPositionId, z.completedAt);
    }
    // IDA-433: ein geprüftes BZ-Gerät zählt wie eine gezählte Position, unter seinem Schlüssel.
    for (const b of e.bzGeraete ?? []) {
      const k = bzSchluessel(b.bzGeraetId);
      if (!stand.has(k)) stand.set(k, z.completedAt);
    }
  }
  return stand;
}

/**
 * IDA-447: die letzte Prüfung je Gerät AN DIESER EINHEIT — aus jedem Check, der das Gerät beantwortet
 * hat (Kurz-, Voll- und Verwaltungscheck). Ein Gerät, das umgesetzt wurde, gilt hier als „noch nie“
 * geprüft, bis es an der neuen Einheit dran war: dort weiß niemand, ob es vollständig ankam.
 */
export function letztePruefungJeGeraet(db: Leser, fahrzeugId: string): Map<string, Date> {
  const stand = new Map<string, Date>();
  for (const z of letzteChecks(db, fahrzeugId)) {
    const e = parseCheckErgebnis(z.ergebnis);
    if (e.version !== 2 || !z.completedAt) continue;
    for (const g of e.geraete) {
      if (g.geraetId && !stand.has(g.geraetId)) stand.set(g.geraetId, z.completedAt);
    }
  }
  return stand;
}

/** Die juengste Entnahme je Artikel AUS DIESER Einheit. */
export function letzteEntnahmeJeArtikel(db: Leser, fahrzeugId: string): Map<string, Date> {
  const zeilen = db.select({ artikelId: buchungen.artikelId, ts: max(buchungen.ts) })
    .from(buchungen)
    .where(and(eq(buchungen.lagerortId, fahrzeugId), eq(buchungen.typ, "entnahme")))
    .groupBy(buchungen.artikelId)
    .all();
  return new Map(zeilen.filter((z) => z.ts).map((z) => [z.artikelId, z.ts as Date]));
}

export type KurzcheckPosition = {
  id: string; artikelId: string; fachLabel: string;
  /** IDA-223: jedes Mal dran. */
  immerZaehlen?: boolean;
};

/** IDA-433: ein BZ-Gerät der Einheit, wie die Stichprobe es sieht. */
export type KurzcheckBz = { id: string; fachLabel: string | null };

/** IDA-447: ein Gerät der Einheit, wie die Gerätestichprobe es sieht. */
export type KurzcheckGeraet = { id: string; fachLabel: string | null; immerPruefen: boolean };

export type KurzcheckVorlage = {
  /** Die heute gezogenen Positionen mit ihrem Grund. */
  auswahl: { id: string; grund: StichprobenGrund; tage: number | null }[];
  /** Positionen, die innerhalb der Garantiefrist gezaehlt sind. */
  abgedeckt: number;
  gesamt: number;
  /**
   * IDA-447: die Geräte des heutigen Kurzchecks — Pflichtgeräte und vier im Wechsel.
   */
  geraete: GeraeteTreffer[];
  /** IDA-447: alle aktiven Geräte der Einheit, auch die heute nicht gezogenen. */
  geraeteGesamt: number;
};

export function kurzcheckVorlage(
  db: Leser,
  args: {
    fahrzeugId: string;
    soll: KurzcheckPosition[];
    /** IDA-433: die aktiven BZ-Geräte der Einheit. */
    bz?: KurzcheckBz[];
    /** IDA-447: die aktiven Geräte der Einheit. */
    geraete?: KurzcheckGeraet[];
    /** Ist Teil des Seeds: ein zweiter Kurzcheck am selben Tag zieht neu. */
    letzterCheckId: string | null;
    now?: Date;
  },
): KurzcheckVorlage {
  const now = args.now ?? new Date();
  const gezaehlt = letzteZaehlungJePosition(db, args.fahrzeugId);
  const entnommen = letzteEntnahmeJeArtikel(db, args.fahrzeugId);
  const verfall = verfallFuerLagerort(db, args.fahrzeugId, now);

  /*
   * IDA-433 — BZ-GERÄTE LAUFEN ALS EIGENE „ARTIKEL" MIT. Jedes Gerät ist eine Position mit eigenem
   * Schlüssel, liegt in seinem Fach, wird nach Tagen seit der letzten Prüfung
   * gewichtet und von der Garantiefrist gezogen. Entnommen wird ein Gerät nicht, ein Verfall hat es
   * nicht — beide Gewichte bleiben aus.
   */
  const bzPositionen: KurzcheckPosition[] = (args.bz ?? []).map((b) => ({
    id: bzSchluessel(b.id), artikelId: bzSchluessel(b.id), fachLabel: b.fachLabel ?? "",
  }));
  const alle: KurzcheckPosition[] = [...args.soll, ...bzPositionen];
  const istBz = new Set(bzPositionen.map((p) => p.id));

  const kandidaten = alle
    .map((p) => {
      const am = gezaehlt.get(p.id) ?? null;
      const entnahme = istBz.has(p.id) ? null : entnommen.get(p.artikelId) ?? null;
      const ampel = istBz.has(p.id) ? undefined : verfall.get(p.artikelId)?.ampel;
      return {
        id: p.id,
        artikelId: p.artikelId,
        tageSeitZaehlung: am === null ? null : Math.max(0, Math.floor((now.getTime() - am.getTime()) / TAG_MS)),
        verbraucht: entnahme !== null && (am === null || entnahme > am),
        verfallBald: ampel !== undefined && ampel !== "gruen",
        immerZaehlen: p.immerZaehlen ?? false,
      };
    });

  // ⚠️ Gezogen wird je Artikel, nie je Position: der Abschluss gleicht den
  // Bestand je Artikel ab, eine Teilsumme buchte das ungezaehlte Fach auf null
  // (`_lib/domain/stichprobe.ts`, Kopf). Deshalb erweitert diese Zeile die
  // Auswahl um jede Position desselben Artikels.
  const gezogen = waehleStichprobe(kandidaten, {
    seed: `${args.fahrzeugId}|${heuteIso(now)}|${args.letzterCheckId ?? ""}`,
  });
  const gezogeneArtikel = new Set(
    gezogen.map((t) => alle.find((p) => p.id === t.id)!.artikelId));
  const auswahl = [...gezogen];
  for (const p of args.soll) {
    if (gezogeneArtikel.has(p.artikelId) && !auswahl.some((t) => t.id === p.id)) {
      const vom = gezogen.find((t) => alle.find((q) => q.id === t.id)!.artikelId === p.artikelId)!;
      auswahl.push({ id: p.id, grund: vom.grund, tage: vom.tage });
    }
  }

  const grenze = now.getTime() - STICHPROBE_GARANTIE_TAGE * TAG_MS;
  const abgedeckt = alle.filter((p) => {
    const am = gezaehlt.get(p.id);
    return am !== undefined && am.getTime() >= grenze;
  }).length;

  /*
   * IDA-447 — DIE GERÄTE, mit demselben Seed wie die Bestückung (ein Neuladen zieht dieselben).
   */
  const geprueft = letztePruefungJeGeraet(db, args.fahrzeugId);
  const geraete = waehleGeraete((args.geraete ?? []).map((g) => {
    const am = geprueft.get(g.id) ?? null;
    return {
      id: g.id, immerPruefen: g.immerPruefen,
      tageSeitPruefung: am === null ? null : Math.max(0, Math.floor((now.getTime() - am.getTime()) / TAG_MS)),
    };
  }), { seed: `${args.fahrzeugId}|${heuteIso(now)}|${args.letzterCheckId ?? ""}` });

  return {
    auswahl, abgedeckt, gesamt: alle.length,
    geraete, geraeteGesamt: (args.geraete ?? []).length,
  };
}

/** Die Id des letzten abgeschlossenen Checks — Teil des Stichproben-Seeds. */
export function letzteCheckId(db: Leser, fahrzeugId: string): string | null {
  return db.select({ id: checks.id }).from(checks)
    .where(and(eq(checks.fahrzeugId, fahrzeugId), isNotNull(checks.completedAt)))
    .orderBy(desc(checks.completedAt), desc(checks.id))
    .limit(1).get()?.id ?? null;
}
