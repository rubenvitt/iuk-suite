/**
 * IDA-479 — VERBRAUCH IM FREIEN ZEITRAUM, je Ort und Artikel. Kein "use client", kein Icon-Import.
 *
 * Die Frage dahinter: „Was ist bei dem Einsatz am Samstag aus RTW 1 weggegangen?" Ein Einsatz hat
 * keine eigene Spur im Lagerbuch; der Check danach bucht die Fehlmenge mit Datum an der Einheit.
 * Einsatztag(e) plus Einheit treffen ihn also, ohne dass jemand am Check eine Nummer eintippt.
 *
 * WAS „VERBRAUCH" HEISST, steht in `statistik.ts` (`bewegungsArt`) und gilt hier unverändert:
 * Regal-Entnahme ohne Ziel und negativer Check-Abgleich an einer Einheit. Die Statistik rechnet
 * in Monaten, diese Liste tagesgenau — dieselbe Zuordnung, damit beide nie auseinanderlaufen.
 *
 * ⚠️ AGGREGIERT IN SQL (`_lib/grenzen.ts`: `better-sqlite3` ist synchron). Zurück kommt eine Zeile
 * je (Artikel, Ort, Typ, Referenzklasse, Vorzeichen), nie die Buchungen selbst.
 */
import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { artikel as artikelTabelle, buchungen } from "../../_db/schema";
import { ortZeile } from "../konstanten";
import { packungVon, type Packung } from "../packung";
import { AUSSONDERN_PRAEFIX, INVENTUR_PRAEFIX, STORNO_PRAEFIX } from "../vorgang";
import type { Leser } from "./bestand";
import { ortStamm } from "./orte";
import { bewegungsArt } from "./statistik";

const CHECK_PRAEFIX = "check:";

export type VerbrauchFilter = { von?: Date; bis?: Date; lagerortId?: string };

export type VerbrauchZeile = {
  /** `<ortId>|<artikelId>` — stabil, eindeutig. */
  id: string;
  ortId: string;
  ortLabel: string;
  /** `einheit` = Fehlmenge im Check an Fahrzeug oder Tasche, `regal` = Entnahme im Lager. */
  art: "einheit" | "regal";
  artikelId: string;
  artikelName: string;
  einheit: string;
  packung: Packung | null;
  menge: number;
};

function beginntMit(praefix: string) {
  return sql`substr(${buchungen.referenz}, 1, ${praefix.length}) = ${praefix}`;
}

export function verbrauchImZeitraum(db: Leser, filter: VerbrauchFilter): VerbrauchZeile[] {
  const bedingungen: SQL[] = [sql`${buchungen.typ} in ('entnahme', 'korrektur')`];
  if (filter.von) bedingungen.push(gte(buchungen.ts, filter.von));
  if (filter.bis) bedingungen.push(lte(buchungen.ts, filter.bis));
  if (filter.lagerortId) bedingungen.push(eq(buchungen.lagerortId, filter.lagerortId));

  const klasse = sql<string>`case
    when ${beginntMit(CHECK_PRAEFIX)} then 'check'
    when ${beginntMit(AUSSONDERN_PRAEFIX)} then 'aussondern'
    when ${beginntMit(INVENTUR_PRAEFIX)} then 'inventur'
    when ${beginntMit(STORNO_PRAEFIX)} then 'storno'
    else '' end`;
  const gruppen = db
    .select({
      artikelId: buchungen.artikelId,
      lagerortId: buchungen.lagerortId,
      typ: buchungen.typ,
      klasse,
      negativ: sql<number>`${buchungen.menge} < 0`,
      summe: sql<number>`sum(${buchungen.menge})`,
    })
    .from(buchungen)
    .where(and(...bedingungen))
    .groupBy(sql`1, 2, 3, 4, 5`)
    .all();

  const stamm = ortStamm(db);
  const summen = new Map<string, { ortId: string; artikelId: string; art: "einheit" | "regal"; menge: number }>();
  for (const g of gruppen) {
    const ort = stamm.get(g.lagerortId);
    const zuordnung = bewegungsArt(
      { typ: g.typ, klasse: g.klasse as Parameters<typeof bewegungsArt>[0]["klasse"], summe: g.summe },
      ort?.typ === "fahrzeug",
    );
    if (!zuordnung || (zuordnung.art !== "einheit" && zuordnung.art !== "regal")) continue;
    const id = `${g.lagerortId}|${g.artikelId}`;
    const s = summen.get(id) ?? { ortId: g.lagerortId, artikelId: g.artikelId, art: zuordnung.art, menge: 0 };
    s.menge += zuordnung.n;
    summen.set(id, s);
  }
  if (summen.size === 0) return [];

  const artikel = new Map(db.select().from(artikelTabelle).all().map((a) => [a.id, a]));
  const zeilen: VerbrauchZeile[] = [];
  for (const [id, s] of summen) {
    if (s.menge <= 0) continue;
    const a = artikel.get(s.artikelId);
    const ort = stamm.get(s.ortId);
    zeilen.push({
      id,
      ortId: s.ortId,
      ortLabel: ort ? ortZeile(ort) : s.ortId,
      art: s.art,
      artikelId: s.artikelId,
      artikelName: a?.name ?? s.artikelId,
      einheit: a?.einheit ?? "",
      packung: a ? packungVon(a) : null,
      menge: s.menge,
    });
  }
  // Einheiten vor dem Lager, dann nach Ort und Artikel.
  return zeilen.sort((x, y) =>
    Number(x.art === "regal") - Number(y.art === "regal")
    || x.ortLabel.localeCompare(y.ortLabel, "de")
    || x.artikelName.localeCompare(y.artikelName, "de"));
}
