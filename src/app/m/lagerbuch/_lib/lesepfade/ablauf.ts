import { fmtVerfall } from "../format";
import { HANDLAGER_ID, istEntnahmebox, type LagerId } from "../konstanten";
import { verwaltungDetailPfad } from "../verwaltungPfad";
import type { Leser } from "./bestand";
import { bestellvorschlag } from "./bestellung";
import { versorgungslagerJeEinheit } from "./lager";
import { lagerortVerfallListe, verfallSeitenListe } from "./verfall";

/**
 * IDA-538 — WAS ABLÄUFT, IN EINER LISTE. Vorher standen Lagerchargen und Meldungen aus Fahrzeugen in
 * zwei Tabellen, obwohl die Frage dieselbe ist: was muss raus, und wo liegt es?
 *
 * Eine Zeile je Charge UND Ort. So sondert der Knopf genau das aus, was die Zeile nennt, und die
 * frühere Rückfrage „alles oder nur Schrank 2?" entfällt. Alles ist serialisierbar (Client-Insel).
 */
export type AblaufZeile = {
  id: string;
  artikelId: string;
  name: string;
  ort: string;
  /** Chargennummer oder die Fächer der Einheit. */
  zusatz: string | null;
  hinweis: string | null;
  menge: string | null;
  verfall: string;
  datum: string;
  abgelaufen: boolean;
  href: string | null;
  /** Nur Abgelaufenes aus dem Lager; `_actions/aussondern.ts` weist alles andere ab. */
  raus: { chargeId: string; lagerortId: string } | null;
};

const ortAdresse = (id: string, typ: "lager" | "fahrzeug"): string | null =>
  typ === "fahrzeug" ? verwaltungDetailPfad("fahrzeuge", id) : istEntnahmebox(id) ? "/verwaltung/entnahmebox" : null;

export function ablaufListe(db: Leser, lagerId: LagerId = HANDLAGER_ID, jetzt: Date = new Date()): AblaufZeile[] {
  const versorgt = versorgungslagerJeEinheit(db);
  const gehoertHierher = (ortId: string) => (versorgt.get(ortId) ?? HANDLAGER_ID) === lagerId;

  const gemeldet = lagerortVerfallListe(db, { nurWarnend: true }, jetzt).filter((m) => gehoertHierher(m.lagerortId));
  const schonDa = new Set(gemeldet.map((m) => `${m.lagerortId}|${m.artikelId}`));
  const zeilen: AblaufZeile[] = gemeldet.map((m) => {
    const faecher = m.faecher.filter((f) => f.verfall).map((f) => `${f.fachLabel} ${fmtVerfall(f.verfall!)}`);
    return {
      id: `ort|${m.lagerortId}|${m.artikelId}`, artikelId: m.artikelId, name: m.artikelName, ort: m.lagerortName,
      zusatz: faecher.length > 0 ? faecher.join(", ") : null, hinweis: null, menge: null,
      verfall: m.verfall, datum: fmtVerfall(m.verfall), abgelaufen: m.abgelaufen,
      href: ortAdresse(m.lagerortId, m.lagerortTyp), raus: null,
    };
  });
  for (const c of verfallSeitenListe(db, jetzt, lagerId)) {
    const grund = {
      artikelId: c.artikelId, name: c.artikelName, zusatz: c.chargenNr, verfall: c.verfall,
      datum: fmtVerfall(c.verfall), abgelaufen: c.abgelaufen,
    };
    for (const o of c.orte) {
      zeilen.push({
        ...grund, id: `charge|${c.chargeId}|${o.id}`, ort: o.name, hinweis: o.zugangshinweis, menge: `${o.menge} ${c.einheit}`,
        href: null, raus: c.abgelaufen ? { chargeId: c.chargeId, lagerortId: o.id } : null,
      });
    }
    // Dieselbe Charge liegt auch draußen. Hat die Einheit sie selbst gemeldet, steht sie schon oben.
    for (const o of c.draussen) {
      if (schonDa.has(`${o.id}|${c.artikelId}`)) continue;
      zeilen.push({
        ...grund, id: `charge|${c.chargeId}|${o.id}`, ort: o.name, hinweis: null, menge: `${o.menge} ${c.einheit}`,
        href: ortAdresse(o.id, o.typ), raus: null,
      });
    }
  }
  return zeilen.sort((a, b) => a.verfall.localeCompare(b.verfall) || a.name.localeCompare(b.name, "de") || a.ort.localeCompare(b.ort, "de", { numeric: true }));
}

/** Die zwei Zahlen an den Auswahlknöpfen eines Lagers. */
export function lagerZahlen(db: Leser, lagerId: LagerId, jetzt: Date = new Date()): { bestellen: number; ablauf: number } {
  return {
    bestellen: bestellvorschlag(db, lagerId).filter((z) => !z.bestellt).length,
    ablauf: ablaufListe(db, lagerId, jetzt).length,
  };
}
