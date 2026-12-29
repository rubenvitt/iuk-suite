import { hallenFahrzeuge, speicherePlan, standorte, hallen } from "./halle/daten";
import type { PlanTeil } from "./halle/regeln";
import { ausVorlage } from "./halle/zeichnen";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb } from "../_db/client";
import { fahrzeugakte, fahrzeugmeldung, fuhrparkplan, pruefung, reifensatz, stammfahrzeug, technikcheck } from "../_db/schema";
import { ladeAkten } from "./akte/daten";
import { reifensatzEingabe, technikEingabe } from "./akte/eingabe";
import { heute as heuteInZone } from "./akte/heute";
import type { PruefArt, ReifenArt, TechnikEingabe } from "./akte/typen";
import { speichereFahrzeug } from "./daten";
import { fahrzeugEingabe } from "./eingabe";
import { punkteFuer } from "./technik/katalog";
import { bearbeiteMeldung, speichereMeldungen } from "./technik/daten";
import type { Einschaetzung, Herkunft, PunktErgebnis } from "./technik/typen";

/**
 * Beispielfahrzeuge, abgestimmt auf die Demodaten der anderen Module: die Funkkenner wie in
 * `einsatzbuch/_lib/stammdaten/vorlage.ts` (`VORLAGE_FAHRZEUGE`), die Kennzeichen wie die Fahrzeuge in
 * `lagerbuch/_lib/seedLokal.ts`. So hat der spätere Erstimport (IDA-256) lokal etwas zum Zuordnen.
 */
const BEISPIELE = [
  { art: "fahrzeug", typ: "ELW 1", funkrufname: "Rotkreuz Uelzen 11-11-1", funkkenner: "11-11-1", kennzeichen: "", standort: "Uelzen" },
  { art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz Uelzen 11-83-1", funkkenner: "11-83-1", kennzeichen: "HN-DRK-1101", standort: "Uelzen" },
  { art: "fahrzeug", typ: "KTW-B", funkrufname: "Rotkreuz Uelzen 11-85-1", funkkenner: "11-85-1", kennzeichen: "HN-DRK-1201", standort: "Uelzen" },
  { art: "fahrzeug", typ: "MTF", funkrufname: "Rotkreuz Uelzen 11-19-1", funkkenner: "11-19-1", kennzeichen: "HN-DRK-1401", standort: "Uelzen" },
  { art: "fahrzeug", typ: "GW-San", funkrufname: "Rotkreuz Bad Bevensen 12-64-1", funkkenner: "12-64-1", kennzeichen: "", standort: "Bad Bevensen" },
  { art: "anhaenger", typ: "Anhänger Betreuung", funkrufname: "Anhänger Betreuung Uelzen", funkkenner: "", kennzeichen: "", standort: "Uelzen" },
] as const;

/** Eine Beispielprüfung: Art, Name, Abstand in Monaten, vor wie vielen Tagen zuletzt, optional der Kilometerteil. */
type P = readonly [art: PruefArt, name: string, monate: number, vorTagen: number, km?: { zuletztKm: number; kmAbstand: number }];

interface BeispielAkte {
  technik: TechnikEingabe;
  /** `null` beim Anhänger. */
  km: { stand: number; vorTagen: number } | null;
  /** `richtig`/`falsch` hängt an der Jahreszeit des Seed-Tags, damit die Reifenampel immer beide Fälle zeigt. */
  aufgezogen: "richtig" | "falsch" | "Ganzjahres";
  saetze: readonly { art: ReifenArt; dot: string; lager: string; groesse: string }[];
  pruefungen: readonly P[];
}

/**
 * Die Akten der Beispielfahrzeuge (IDA-299), Schlüssel ist der Funkrufname aus `BEISPIELE`. Alle Tage
 * stehen relativ zum Seed-Tag, damit die Ampel lokal jede Farbe zeigt: der RTW ist bei der HU überfällig
 * und fährt die falschen Reifen, beim KTW steht die UVV bald an, der MTF ist rundum in Ordnung.
 */
const AKTEN: Record<string, BeispielAkte> = {
  "Rotkreuz Uelzen 11-11-1": {
    technik: { modell: "VW T6.1 Kombi", baujahr: 2020, laengeCm: 530, breiteCm: 190, hoeheCm: 199, zggKg: 3200, leerKg: 2510, staerke: [1, 1, 2], sitze: 5, tragen: 0, motorArt: "diesel", tueren: 5, leistungKw: 110, reifenJeAchse: [2, 2], fuehrerschein: "B", besonderheiten: ["Sondersignal", "Anhängerkupplung", "Standheizung"] },
    km: { stand: 84210, vorTagen: 6 }, aufgezogen: "richtig",
    saetze: [{ art: "Winter", dot: "3822", lager: "Fahrzeughalle Uelzen, Regal 2", groesse: "235/65 R17" }, { art: "Sommer", dot: "1423", lager: "Fahrzeughalle Uelzen, Regal 2", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 24, 712], ["UVV", "UVV-Prüfung", 12, 190], ["Service", "Inspektion", 12, 290, { zuletztKm: 69400, kmAbstand: 30000 }], ["Weitere", "Feuerlöscher", 24, 410]],
  },
  "Rotkreuz Uelzen 11-83-1": {
    technik: { modell: "Mercedes Sprinter 519, Kofferaufbau", baujahr: 2016, laengeCm: 695, breiteCm: 230, hoeheCm: 285, zggKg: 5000, leerKg: 4120, staerke: [0, 1, 1], sitze: 4, tragen: 1, motorArt: "diesel", tueren: 3, leistungKw: 140, reifenJeAchse: [2, 4], fuehrerschein: "C1", besonderheiten: ["Sondersignal", "Rückfahrkamera", "Landstrom"] },
    km: { stand: 152340, vorTagen: 2 }, aufgezogen: "falsch",
    saetze: [{ art: "Winter", dot: "4121", lager: "Reifenservice Uelzen", groesse: "235/65 R17" }, { art: "Sommer", dot: "2022", lager: "Reifenservice Uelzen", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 12, 371], ["UVV", "UVV-Prüfung", 12, 340], ["Service", "Inspektion", 12, 150, { zuletztKm: 133140, kmAbstand: 20000 }], ["Weitere", "Feuerlöscher", 24, 200], ["Weitere", "Medizinprodukte (STK)", 12, 160]],
  },
  "Rotkreuz Uelzen 11-85-1": {
    technik: { modell: "Mercedes Sprinter 316, Kastenwagen", baujahr: 2018, laengeCm: 593, breiteCm: 202, hoeheCm: 270, zggKg: 3880, leerKg: 3150, staerke: [0, 1, 1], sitze: 5, tragen: 1, motorArt: "diesel", tueren: 4, leistungKw: 120, reifenJeAchse: [2, 2], fuehrerschein: "C1", besonderheiten: ["Sondersignal", "Allrad", "Anhängerkupplung"] },
    km: { stand: 96820, vorTagen: 20 }, aufgezogen: "richtig",
    saetze: [{ art: "Winter", dot: "4423", lager: "Fahrzeughalle Uelzen, Regal 3", groesse: "235/65 R17" }, { art: "Sommer", dot: "1824", lager: "Fahrzeughalle Uelzen, Regal 3", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 12, 100], ["UVV", "UVV-Prüfung", 12, 353], ["Service", "Inspektion", 12, 120, { zuletztKm: 90100, kmAbstand: 30000 }], ["Weitere", "Feuerlöscher", 24, 300]],
  },
  "Rotkreuz Uelzen 11-19-1": {
    technik: { modell: "VW Crafter 35, 9-Sitzer", baujahr: 2022, laengeCm: 599, breiteCm: 204, hoeheCm: 259, zggKg: 3500, leerKg: 2490, staerke: [0, 1, 8], sitze: 9, tragen: 0, motorArt: "diesel", tueren: 4, leistungKw: 103, reifenJeAchse: [2, 2], fuehrerschein: "B", besonderheiten: ["Anhängerkupplung"] },
    km: { stand: 63410, vorTagen: 9 }, aufgezogen: "Ganzjahres",
    saetze: [{ art: "Ganzjahres", dot: "2224", lager: "", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 24, 300], ["UVV", "UVV-Prüfung", 12, 60], ["Service", "Inspektion", 24, 200, { zuletztKm: 51200, kmAbstand: 30000 }], ["Weitere", "Feuerlöscher", 24, 60]],
  },
  "Rotkreuz Bad Bevensen 12-64-1": {
    technik: { modell: "MAN TGL 8.190, Kofferaufbau", baujahr: 2012, laengeCm: 740, breiteCm: 245, hoeheCm: 330, zggKg: 7490, leerKg: 5880, staerke: [0, 1, 5], sitze: 6, tragen: 4, motorArt: "diesel", tueren: 3, leistungKw: 140, reifenJeAchse: [2, 4], fuehrerschein: "C1", besonderheiten: ["Sondersignal", "Ladebordwand", "Stromerzeuger", "Anhängerkupplung"] },
    km: { stand: 41260, vorTagen: 34 }, aufgezogen: "richtig",
    saetze: [{ art: "Winter", dot: "4020", lager: "Wache Bad Bevensen", groesse: "235/65 R17" }, { art: "Sommer", dot: "1622", lager: "Wache Bad Bevensen", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 12, 120], ["UVV", "UVV-Prüfung", 12, 90], ["Service", "Inspektion", 12, 200, { zuletztKm: 38900, kmAbstand: 30000 }], ["Weitere", "Stromerzeuger (DGUV V3)", 12, 345], ["Weitere", "Ladebordwand", 12, 30]],
  },
  "Anhänger Betreuung Uelzen": {
    technik: { modell: "Humbaur Kofferanhänger HK 202513", baujahr: 2019, laengeCm: 390, breiteCm: 175, hoeheCm: 220, zggKg: 2000, leerKg: 640, staerke: null, sitze: 0, tragen: 0, motorArt: null, tueren: 2, leistungKw: null, reifenJeAchse: [2, 2], fuehrerschein: "BE", besonderheiten: ["Tempo 100", "Auflaufbremse"] },
    km: null, aufgezogen: "Ganzjahres",
    saetze: [{ art: "Ganzjahres", dot: "0819", lager: "", groesse: "235/65 R17" }],
    pruefungen: [["HU", "HU (TÜV)", 24, 500], ["Weitere", "Wartung Auflaufbremse", 24, 300]],
  },
};

/** Kalendertag `tage` Tage vor `tag` (`JJJJ-MM-TT`) — reine Kalenderrechnung in UTC, ohne Zeitzone. */
function tageVor(tag: string, tage: number): string {
  const [j, m, t] = tag.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1, t - tage)).toISOString().slice(0, 10);
}

/**
 * Füllt die Akten der Beispielfahrzeuge nach — nur dort, wo ein Fahrzeug mit dem Funkrufnamen aus
 * `AKTEN` noch gar nichts hat (keine Aktenzeile, keine Prüfung, kein Reifensatz). Was jemand lokal
 * eingetragen hat, bleibt unberührt. Schreibt bewusst direkt in die Tabellen statt über
 * `akte/daten.ts`: die Beispielprüfungen bringen ihren `zuletztKm` mit, den `speicherePruefung` nicht annimmt.
 */
export function seedLokalAkten(db: FahrzeugeDb, heute: string = heuteInZone(), jetzt = new Date()): number {
  // Oktober bis März ist Winterreifenzeit (dieselbe Grenze wie die Saisonregel in `akte/regeln.ts`).
  const monat = Number(heute.slice(5, 7));
  const richtig: ReifenArt = monat >= 10 || monat <= 3 ? "Winter" : "Sommer";
  const falsch: ReifenArt = richtig === "Winter" ? "Sommer" : "Winter";
  return db.transaction((tx) => {
    let gefuellt = 0;
    const fahrzeuge = tx.select({ id: stammfahrzeug.id, funkrufname: stammfahrzeug.funkrufname }).from(stammfahrzeug)
      .where(and(inArray(stammfahrzeug.funkrufname, Object.keys(AKTEN)), isNull(stammfahrzeug.geloeschtAm))).all();
    const gesehen = new Set<string>();
    for (const f of fahrzeuge) {
      // Der Funkrufname ist nicht eindeutig: bei zwei gleichnamigen Fahrzeugen bekommt nur das erste die Akte.
      if (gesehen.has(f.funkrufname)) continue;
      gesehen.add(f.funkrufname);
      const belegt = tx.select({ id: fahrzeugakte.stammId }).from(fahrzeugakte).where(eq(fahrzeugakte.stammId, f.id)).get()
        ?? tx.select({ id: pruefung.id }).from(pruefung).where(eq(pruefung.stammId, f.id)).limit(1).get()
        ?? tx.select({ id: reifensatz.id }).from(reifensatz).where(eq(reifensatz.stammId, f.id)).limit(1).get();
      if (belegt) continue;
      const a = AKTEN[f.funkrufname];
      const t = technikEingabe.parse(a.technik);
      tx.insert(fahrzeugakte).values({
        stammId: f.id, modell: t.modell, baujahr: t.baujahr, laengeCm: t.laengeCm, breiteCm: t.breiteCm, hoeheCm: t.hoeheCm, zggKg: t.zggKg, leerKg: t.leerKg,
        staerkeF: t.staerke?.[0] ?? null, staerkeU: t.staerke?.[1] ?? null, staerkeM: t.staerke?.[2] ?? null,
        sitze: t.sitze, tragen: t.tragen,
        motorArt: t.motorArt, tueren: t.tueren, leistungKw: t.leistungKw, reifenJeAchse: t.reifenJeAchse, fuehrerschein: t.fuehrerschein, besonderheiten: t.besonderheiten,
        km: a.km?.stand ?? null, kmAm: a.km ? tageVor(heute, a.km.vorTagen) : null,
        reifenAufgezogen: a.aufgezogen === "richtig" ? richtig : a.aufgezogen === "falsch" ? falsch : a.aufgezogen,
      }).run();
      for (const s of a.saetze) tx.insert(reifensatz).values({ id: nanoid(), stammId: f.id, ...reifensatzEingabe.parse(s) }).run();
      for (const [art, name, monate, vorTagen, km] of a.pruefungen) {
        tx.insert(pruefung).values({
          id: nanoid(), stammId: f.id, art, name, monate, zuletzt: tageVor(heute, vorTagen),
          kmAbstand: km?.kmAbstand ?? null, zuletztKm: km?.zuletztKm ?? null, angelegtAm: jetzt,
        }).run();
      }
      gefuellt++;
    }
    return gefuellt;
  });
}

/** Eine Beispielmeldung (IDA-490); `check` = aus dem technischen Check desselben Tages. Namen sind erfunden. */
interface BeispielMeldung {
  funkrufname: string;
  vorTagen: number;
  herkunft: Herkunft;
  kategorie: string | null;
  punkt: string | null;
  beschreibung: string;
  schadensstelle: string | null;
  einschaetzung: Einschaetzung;
  name: string;
  /** Danach bearbeitet: in Bearbeitung mit Zuständigkeit, oder erledigt mit Maßnahme. */
  danach?: { status: "in_bearbeitung" | "erledigt"; zustaendig: string; massnahme?: string };
}

const MELDUNGEN: readonly BeispielMeldung[] = [
  {
    funkrufname: "Rotkreuz Uelzen 11-83-1", vorTagen: 1, herkunft: "technikcheck", kategorie: "bremsen", punkt: "betriebsbremse",
    beschreibung: "Bremse zieht beim Bremsen deutlich nach links\nBremsscheibe vorn links mit tiefen Riefen.", schadensstelle: "vorn links",
    einschaetzung: "nicht_einsatzbereit", name: "Alex Beispiel",
  },
  {
    funkrufname: "Rotkreuz Uelzen 11-83-1", vorTagen: 1, herkunft: "technikcheck", kategorie: "licht", punkt: "kennzeichenlicht",
    beschreibung: "Kennzeichenleuchte flackert", schadensstelle: "hinten", einschaetzung: "einsatzbereit", name: "Alex Beispiel",
  },
  {
    funkrufname: "Rotkreuz Uelzen 11-85-1", vorTagen: 2, herkunft: "direkt", kategorie: "fahrerplatz", punkt: "warnanzeigen",
    beschreibung: "Warnleuchte Motorsteuerung geht während der Fahrt kurz an", schadensstelle: null, einschaetzung: "unklar", name: "Kim Muster",
  },
  {
    funkrufname: "Rotkreuz Uelzen 11-11-1", vorTagen: 9, herkunft: "direkt", kategorie: null, punkt: null,
    beschreibung: "Kratzer an der Schiebetür rechts", schadensstelle: "Schiebetür rechts", einschaetzung: "einsatzbereit", name: "Sam Probe",
    danach: { status: "in_bearbeitung", zustaendig: "Fuhrpark" },
  },
  {
    funkrufname: "Rotkreuz Uelzen 11-19-1", vorTagen: 20, herkunft: "technikcheck", kategorie: "reifen", punkt: "reifendruck",
    beschreibung: "Reifendruck hinten rechts zu niedrig", schadensstelle: "hinten rechts", einschaetzung: "einsatzbereit", name: "Kim Muster",
    danach: { status: "erledigt", zustaendig: "Fuhrpark", massnahme: "Reifen aufgepumpt, Ventil geprüft" },
  },
];

/** Die Fahrzeuge mit einem technischen Check in der Historie: vor wie vielen Tagen, von wem, Kilometer. */
const CHECKS: readonly { funkrufname: string; vorTagen: number; name: string; km: number | null }[] = [
  { funkrufname: "Rotkreuz Uelzen 11-83-1", vorTagen: 1, name: "Alex Beispiel", km: 152340 },
  { funkrufname: "Rotkreuz Uelzen 11-83-1", vorTagen: 15, name: "Kim Muster", km: 151980 },
  { funkrufname: "Rotkreuz Uelzen 11-19-1", vorTagen: 20, name: "Kim Muster", km: 63380 },
  { funkrufname: "Anhänger Betreuung Uelzen", vorTagen: 30, name: "Sam Probe", km: null },
];

/**
 * Meldungen und Checks der Beispielfahrzeuge (IDA-490) — nur, solange es noch gar keine Meldung und keinen
 * Check gibt. Der RTW wird über seine Meldung nicht einsatzbereit, der KTW ungeklärt; der ELW hat einen
 * Mangel in Bearbeitung, der MTF einen erledigten. Meldungen laufen über `speichereMeldungen`, damit die
 * Regel zur Einsatzbereitschaft greift; die Checks stehen direkt in der Tabelle (erfasst wird ab Etappe 2).
 */
export function seedLokalTechnik(db: FahrzeugeDb, heute: string = heuteInZone(), jetzt = new Date()): number {
  if (db.select({ id: fahrzeugmeldung.id }).from(fahrzeugmeldung).limit(1).get() || db.select({ id: technikcheck.id }).from(technikcheck).limit(1).get()) return 0;
  const akten = new Map<string, ReturnType<typeof ladeAkten>[number]>();
  for (const a of ladeAkten(db, { mitInaktiven: true })) if (!akten.has(a.fahrzeug.funkrufname)) akten.set(a.fahrzeug.funkrufname, a);
  const vor = (tage: number, stunde = 8) => new Date(Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth(), jetzt.getUTCDate() - tage, stunde));
  let n = 0;
  db.transaction((tx) => {
    const checkIds = new Map<string, string>();
    for (const [i, c] of CHECKS.entries()) {
      const akte = akten.get(c.funkrufname);
      if (!akte) continue;
      const vorlage = punkteFuer(akte);
      const maengel = MELDUNGEN.filter((m) => m.funkrufname === c.funkrufname && m.vorTagen === c.vorTagen && m.herkunft === "technikcheck");
      const ergebnisse: PunktErgebnis[] = vorlage.flatMap((k) => k.punkte.map((p): PunktErgebnis => {
        if (maengel.some((m) => m.punkt === p.schluessel)) return { punkt: p.schluessel, ergebnis: "mangel" };
        return p.stufe ? { punkt: p.schluessel, ergebnis: "ok", stufe: "dreiviertel" } : { punkt: p.schluessel, ergebnis: "ok" };
      }));
      const id = nanoid();
      tx.insert(technikcheck).values({
        id, stammId: akte.fahrzeug.id, art: "technisch", name: c.name, km: c.km, kmVorher: c.km, kmHinweis: c.km === null ? "anhaenger" : "gleich",
        vorlage, ergebnisse, bemerkung: null, abgeschlossenAm: vor(c.vorTagen), vorgangId: `seed-check-${i}`, quelleTyp: "oidc", quelleId: null,
      }).run();
      checkIds.set(`${c.funkrufname}|${c.vorTagen}`, id);
    }
    for (const [i, m] of MELDUNGEN.entries()) {
      const akte = akten.get(m.funkrufname);
      if (!akte) continue;
      const checkId = m.herkunft === "technikcheck" ? checkIds.get(`${m.funkrufname}|${m.vorTagen}`) ?? null : null;
      const { ids } = speichereMeldungen(tx, {
        stammId: akte.fahrzeug.id, vorgangId: `seed-meldung-${i}`, herkunft: m.herkunft, name: m.name, checkId,
        meldungen: [{ position: 0, kategorie: m.kategorie, punkt: m.punkt, beschreibung: m.beschreibung, schadensstelle: m.schadensstelle, einschaetzung: m.einschaetzung, fotos: 0 }],
      }, vor(m.vorTagen, 9));
      if (m.danach) {
        bearbeiteMeldung(tx, ids[0], {
          status: m.danach.status, zustaendig: m.danach.zustaendig, notizen: "", massnahme: m.danach.massnahme ?? "",
          erledigtAm: m.danach.status === "erledigt" ? tageVor(heute, m.vorTagen - 2) : null,
        }, "Fuhrpark", heute, vor(m.vorTagen - 2, 10));
      }
      n++;
    }
  });
  return n;
}

/** Termin und eigene Prüfpunkte des Fuhrparkchecks: einer überfällig, einer bald. Nur, solange es noch keinen Plan gibt. */
export function seedLokalFuhrpark(db: FahrzeugeDb, heute: string = heuteInZone()): number {
  if (db.select({ id: fuhrparkplan.stammId }).from(fuhrparkplan).limit(1).get()) return 0;
  const [erstes, zweites] = ladeAkten(db).filter((a) => a.fahrzeug.art === "fahrzeug").map((a) => a.fahrzeug.id);
  if (erstes) {
    db.insert(fuhrparkplan).values({
      stammId: erstes, termin: tageVor(heute, 12),
      zusatz: [{ schluessel: "x_ladebordwand", titel: "Ladebordwand", aktiv: true, punkte: ["Bedienelemente", "Plattform", "Verriegelung", "Warnleuchten"].map((titel, i) => ({ schluessel: `x_lbw_${i + 1}`, titel, aktiv: true })) }],
    }).run();
  }
  if (zweites) db.insert(fuhrparkplan).values({ stammId: zweites, termin: tageVor(heute, -14) }).run();
  return [erstes, zweites].filter(Boolean).length;
}

/** Zwei Hallen für den ersten Standort. Nur, solange es noch keinen Grundriss gibt. */
export function seedLokalHallenplan(db: FahrzeugeDb): boolean {
  const standort = standorte(db)[0];
  if (standort === undefined || hallen(db).length > 0) return false;
  const ids = hallenFahrzeuge(db, standort).map((f) => f.id);
  const teil = (id: string, art: PlanTeil["art"], name: string, x: number, y: number, breite: number, laenge: number): PlanTeil =>
    ({ id, art, name, x, y, breite, laenge, hoehe: art === "platz" ? 350 : null, fahrzeugId: null });
  speicherePlan(db, "seed-halle-1", {
    standort, name: "Halle 1", stand: 0,
    teile: [
      teil("h1", "halle", "Haupthalle", 100, 100, 1800, 900), teil("h2", "halle", "Anbau", 1900, 100, 700, 1600), teil("r1", "raum", "Lager", 100, 1100, 900, 600),
      ...[0, 1, 2, 3].map((i) => teil(`t${i + 1}`, "tor", `Tor ${i + 1}`, 200 + i * 430, 950, 380, 50)),
      ...[0, 1, 2, 3].map((i) => ({ ...teil(`p${i + 1}`, "platz", `Platz ${i + 1}`, 200 + i * 430, 200, 380, 700), fahrzeugId: ids[i] ?? null })),
      teil("d1", "tuer", "", 500, 1085, 100, 30), teil("d2", "tuer", "", 85, 300, 30, 100), teil("f1", "fenster", "", 600, 85, 250, 30), teil("f2", "fenster", "", 1200, 85, 250, 30),
      teil("s1", "saeule", "", 1880, 980, 40, 40), teil("e1", "einrichtung", "Regal", 120, 1600, 400, 80),
      { ...teil("p5", "platz", "Platz 5", 2000, 900, 500, 700), fahrzeugId: ids[4] ?? null },
    ],
  });
  speicherePlan(db, "seed-halle-2", {
    standort, name: "Halle 2", stand: 0,
    teile: ausVorlage({ breite: 1200, laenge: 1000, plaetze: 2, tore: true }, (() => { let n = 0; return () => `v${++n}`; })()),
  });
  return true;
}

/**
 * Lokale Demodaten — bewusst NICHT am Boot (`bootstrap.ts`, Eintrag fahrzeuge). Idempotent: steht schon
 * ein Fahrzeug im Bestand, kommt kein Fahrzeug dazu (additiv, nichts wird überschrieben). Die Akten
 * (`seedLokalAkten`) und die Meldungen und Checks (`seedLokalTechnik`) werden auch auf einem schon geseedeten
 * Bestand nachgezogen.
 */
export async function seedLokalFahrzeuge(db: FahrzeugeDb): Promise<string[]> {
  const meldungen: string[] = [];
  if (db.select({ id: stammfahrzeug.id }).from(stammfahrzeug).limit(1).get()) {
    meldungen.push("fahrzeuge: Bestand vorhanden, kein Fahrzeug angelegt");
  } else {
    for (const b of BEISPIELE) speichereFahrzeug(db, null, fahrzeugEingabe.parse({ ...b, bemerkung: "", aktiv: true }));
    meldungen.push(`fahrzeuge: ${BEISPIELE.length} Beispielfahrzeuge angelegt`);
  }
  const akten = seedLokalAkten(db);
  meldungen.push(akten > 0 ? `fahrzeuge: ${akten} Fahrzeugakten gefüllt` : "fahrzeuge: Akten vorhanden, nichts geändert");
  const technik = seedLokalTechnik(db);
  meldungen.push(technik > 0 ? `fahrzeuge: ${technik} Fahrzeugmeldungen angelegt` : "fahrzeuge: Meldungen oder Checks vorhanden, nichts geändert");
  const fuhrpark = seedLokalFuhrpark(db);
  if (fuhrpark > 0) meldungen.push(`fahrzeuge: ${fuhrpark} Termine für den Fuhrparkcheck angelegt`);
  if (seedLokalHallenplan(db)) meldungen.push("fahrzeuge: Grundriss einer Fahrzeughalle angelegt");
  return meldungen;
}
