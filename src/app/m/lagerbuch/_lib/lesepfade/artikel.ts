/**
 * Lesepfade rund um Artikel und Chargen. Kein "use client", kein Icon-Import.
 *
 * WAS SICH GEGENUEBER `queries.ts:35-71` AENDERT: nur die ABFRAGEFORM.
 * `artikelListe` faehrt heute 3·N Abfragen (`:40`, `:29-30`); ab jetzt sind es
 * drei — Artikel, Bestand je Artikel, Rest je Charge (§5.2.4).
 *
 * WAS SICH NICHT AENDERT (§5.2.1, normativ): Liste und Detail-Bestandszahl
 * rechnen HANDLAGER; der Buchungsverlauf im Detail bleibt
 * LAGERORT-UEBERGREIFEND, weil er Umlagerungen aufs Fahrzeug als Aktivitaet zeigt
 * (`queries.ts:65-66`). Wer ihn „konsistent" auf den Handlager filtert, macht
 * jede Umlagerung unsichtbar.
 */
import { desc, eq, inArray } from "drizzle-orm";
import { artikel, buchungen, chargen } from "../../_db/schema";
import { istAbgelaufen, verfallStatus, verfallSchwellen, type Ampel } from "../domain/verfall";
import { braucht } from "../domain/vorschlag";
import { chargeText } from "../format";
import { ARTIKEL_VERLAUF_GRENZE } from "../grenzen";
import {
  bestandJeArtikelImBereich, restJeChargeAnOrt, restJeChargeImBereich, verteilungJeCharge,
  type Leser,
} from "./bestand";
import type { Lagerbereich } from "../domain/orte";
import { HANDLAGER_ID, HANDLAGER_NAME, type LagerId } from "../konstanten";
import { lagerAus, lagerArtikelDaten, lagerArtikelVon } from "./lager";
import { handlagerOrte, lagerOrte } from "./orte";

export type ChargeZeile = { id: string; chargenNr: string; verfall: string; rest: number };

export type FefoSortierbareCharge = {
  id: string;
  verfall: string;
  createdAt: Date;
};

/** Dieselbe totale Ordnung wie `_lib/domain/fefo.ts`: Verfall, Alter, ID. */
export function vergleicheFefoCharge(a: FefoSortierbareCharge, b: FefoSortierbareCharge): number {
  return a.verfall.localeCompare(b.verfall)
    || a.createdAt.getTime() - b.createdAt.getTime()
    || a.id.localeCompare(b.id);
}

export type ArtikelZeile = {
  id: string; name: string; einheit: string; fach: string; mindestbestand: number;
  bestand: number; aktiv: boolean;
  /** DRK-294 — Schreibweise am Artikel, `null` heisst „ohne Kategorie". */
  kategorie: string | null;
  /** VORGERECHNET fuer `_lib/artikelFilter.ts` — eine Client-Insel darf keine
   *  Ampel rechnen (§5.1, Falle 6). */
  unterMindest: boolean;
  chargeKritisch: boolean;
  naechsteCharge: { chargenNr: string; verfall: string } | null;
};

/**
 * Chargen EINES Artikels mit Rest IM HANDLAGER-BEREICH, also der Wurzel und
 * ihren Schraenken (`handlagerOrte`).
 *
 * ⚠️ AUFGEBRAUCHTE CHARGEN BLEIBEN IN DER LISTE, mit `rest: 0`. Das Artikel-Detail
 * zeigt sie (die Chargennummer ist ein Fundstueck), und `?? 0` macht aus der
 * fehlenden Aggregatzeile die 0.
 *
 * ⚠️ DRK-354 — DER FRUEHERE DRITTE PARAMETER IST WEG. Er nahm eine nackte
 * Ortsliste und hatte in der Anwendung keinen einzigen Aufrufer: jeder Ruf kam
 * ohne ihn, nur ein Prueftext reichte `["rtw"]` durch. Damit war er
 * ausschliesslich das, was DRK-354 beseitigt — ein Schlitz, in den Bereich und
 * Einzelort gleich aussehend hineinpassen. Wer den Rest je Charge an genau
 * einem Ort braucht, nimmt `restJeChargeAnOrt`; fuer eine ganze Seite je
 * Lagerort steht `chargenJeArtikelAmLagerort` darunter.
 */
export function chargenMitRest(
  db: Leser, artikelId: string, bereich: Lagerbereich = handlagerOrte(db),
): ChargeZeile[] {
  const chs = db.select().from(chargen).where(eq(chargen.artikelId, artikelId)).all();
  const rest = restJeChargeImBereich(db, bereich);
  // Vor der Projektion sortieren: `createdAt` entscheidet, bleibt aber intern.
  return chs
    .sort(vergleicheFefoCharge)
    .map((c) => ({
      id: c.id, chargenNr: c.chargenNr, verfall: c.verfall, rest: rest.get(c.id) ?? 0,
    }));
}

/**
 * Chargen MIT REST an einem Lagerort, je Artikel — EINE Aggregation fuer die
 * ganze Seite.
 *
 * ⚠️ NICHT DURCH `chargenMitRest` JE ARTIKEL ERSETZEN: das aggregiert bei JEDEM
 * Aufruf den GESAMTEN Lagerort neu (`restJeCharge`), ein Fahrzeugblatt mit 60
 * Soll-Artikeln faehrt damit 60 Vollaggregationen fuer eine Seite (§5.2.3).
 *
 * ⚠️ HIER STEHEN NUR CHARGEN MIT `rest > 0` — anders als bei `chargenMitRest`,
 * wo die aufgebrauchte Charge als Fundstueck sichtbar bleibt. Der Aufrufer ist
 * die Chargenauswahl im Aussondern-Dialog, und was nicht da liegt, kann nicht
 * ausgesondert werden.
 */
export function chargenJeArtikelAmLagerort(
  db: Leser, lagerortId: string,
): Map<string, ChargeZeile[]> {
  const rest = restJeChargeAnOrt(db, lagerortId);
  const ids = [...rest.entries()].filter(([, r]) => r > 0).map(([id]) => id);
  if (ids.length === 0) return new Map();

  const karte = new Map<string, ChargeZeile[]>();
  // Vor der Projektion sortieren: `createdAt` entscheidet mit, bleibt aber intern.
  for (const c of db.select().from(chargen).where(inArray(chargen.id, ids)).all()
    .sort(vergleicheFefoCharge)) {
    const liste = karte.get(c.artikelId) ?? [];
    liste.push({
      id: c.id, chargenNr: c.chargenNr, verfall: c.verfall, rest: rest.get(c.id) ?? 0,
    });
    karte.set(c.artikelId, liste);
  }
  return karte;
}

export function artikelListe(
  db: Leser, opts: { inklInaktiv?: boolean; lagerId?: LagerId } = {}, now: Date = new Date(),
): ArtikelZeile[] {
  const schwellen = verfallSchwellen();
  const arts = opts.inklInaktiv
    ? db.select().from(artikel).all()
    : db.select().from(artikel).where(eq(artikel.aktiv, true)).all();
  // DREI Abfragen statt 3·N: Artikel, Bestand je Artikel, Rest je Charge.
  const bereich = lagerOrte(db, opts.lagerId ?? HANDLAGER_ID);
  // IDA-456 — Fach und Mindestmenge des gewählten Lagers (Handlager: die Werte am Artikel).
  const lagerDaten = opts.lagerId ? lagerArtikelDaten(db, opts.lagerId) : null;
  const bestand = bestandJeArtikelImBereich(db, bereich);
  const rest = restJeChargeImBereich(db, bereich);

  /**
   * ⚠️ DIE CHARGEN WERDEN EINMAL NACH ARTIKEL GRUPPIERT, nicht je Artikel neu
   * durchsucht. Vorher stand hier ein `alleChargen.filter(...)` INNERHALB der
   * `map` — also O(N_Artikel · N_Chargen), genau die Klasse, gegen die
   * `lesepfade/bestand.ts` geschrieben ist und die dort fuer `buchungen` schon
   * beseitigt wurde. Fuer `chargen` war sie stehen geblieben: bei 800 Artikeln
   * und 4000 Chargen sind das 3,2 Mio. Durchlaeufe JE SEITENAUFRUF, und
   * `better-sqlite3` ist SYNCHRON — die Artikelseite blockiert dabei die GANZE
   * Suite, nicht nur dieses Modul (§5.2.3 b).
   *
   * Nur Chargen MIT REST kommen in die Gruppe: `naechste` fragt ohnehin nur nach
   * ihnen, und eine leergebuchte Charge traegt sonst Speicher und Sortierzeit
   * ohne je gewaehlt zu werden.
   */
  const alleChargenZeilen = db.select().from(chargen).all();
  const chargenJeArtikel = new Map<string, typeof alleChargenZeilen>();
  for (const c of alleChargenZeilen) {
    if ((rest.get(c.id) ?? 0) <= 0) continue;
    const gruppe = chargenJeArtikel.get(c.artikelId);
    if (gruppe) gruppe.push(c);
    else chargenJeArtikel.set(c.artikelId, [c]);
  }

  return arts.map((a) => {
    const b = bestand.get(a.id) ?? 0;
    const lager = lagerDaten ? lagerArtikelVon(lagerDaten, a.id) : a;
    // `sort` mutiert — die Gruppe gehoert dieser Funktion allein, also
    // unbedenklich, und sie wird je Artikel genau einmal sortiert.
    const naechste = chargenJeArtikel.get(a.id)?.sort(vergleicheFefoCharge)[0] ?? null;
    const s = naechste ? verfallStatus(naechste.verfall, schwellen, now) : null;
    return {
      id: a.id, name: a.name, einheit: a.einheit, fach: lager.fach,
      mindestbestand: lager.mindestbestand, aktiv: a.aktiv, kategorie: a.kategorie,
      // EIN LAGER (Standard Handlager), nicht die Summe ueber alle Lagerorte (§5.2.1).
      bestand: b,
      unterMindest: braucht(b, lager.mindestbestand),
      chargeKritisch: s !== null && s.ampel !== "gruen",
      naechsteCharge: naechste ? { chargenNr: naechste.chargenNr, verfall: naechste.verfall } : null,
    };
  });
}

// `_now` bleibt Teil der Signatur (Symmetrie mit `artikelDetailHelfer`, das die
// Zeit fuer die Ampel braucht) und unbenutzt: der Bestand und der Verlauf haengen
// nicht von der Uhrzeit ab, nur die Chargen-Ampel — und die liegt bei
// `artikelDetailHelfer`.
export function artikelDetail(
  db: Leser, id: string, _now: Date = new Date(), lagerId: LagerId = HANDLAGER_ID,
) {
  const a = db.select().from(artikel).where(eq(artikel.id, id)).get();
  if (!a) return null;
  const bu = db
    .select().from(buchungen).where(eq(buchungen.artikelId, id))
    // Zweitsortierung nach `id`: `ts` sind UNIX-SEKUNDEN, und ein Check-Abschluss
    // schreibt mehrere Zeilen in DERSELBEN Sekunde (§5.14.4).
    .orderBy(desc(buchungen.ts), desc(buchungen.id))
    // ⚠️ DER DECKEL GEHOERT IN DIE ABFRAGE, nicht in ein `slice` danach. Vorher
    // holte diese Zeile ALLE Buchungen des Artikels in den Prozess und schnitt
    // erst in JS auf acht — `better-sqlite3` ist SYNCHRON, ein Artikel mit langer
    // Historie blockierte damit die GANZE Suite (§5.2.3, Falle 10).
    // `GRENZE + 1` gelesen, `GRENZE` gezeigt: nur so ist `mehrVorhanden`
    // beobachtbar, ohne eine zweite Abfrage (dieselbe Form wie Journal, Checks
    // und BZ-Logbuch).
    .limit(ARTIKEL_VERLAUF_GRENZE + 1)
    .all();
  return {
    artikel: a,
    bestand: bestandJeArtikelImBereich(db, lagerOrte(db, lagerId)).get(id) ?? 0,
    chargen: chargenMitRest(db, id, lagerOrte(db, lagerId)),
    // LAGERORT-UEBERGREIFEND — siehe Kopfkommentar.
    buchungen: bu.slice(0, ARTIKEL_VERLAUF_GRENZE).map((b) => ({
      id: b.id, ts: b.ts, typ: b.typ, menge: b.menge, kommentar: b.kommentar,
      quelleTyp: b.quelleTyp, quelleId: b.quelleId,
      // ⚠️ `referenz` GEHOERT IN DIE PROJEKTION (DRK-344). Der Drawer beschriftet
      // die Zeile ueber `journalZeile`, und das unterscheidet Aussonderung,
      // Inventurdifferenz und Handkorrektur allein an diesem Feld — alle drei
      // tragen `typ: "korrektur"`. Ohne die Spalte stuende im Artikel-Verlauf
      // weiter „Korrektur", waehrend das Journal daneben „Aussonderung" sagt.
      referenz: b.referenz,
      // ⚠️ DER LAGERORT GEHOERT AUS DEMSELBEN GRUND HINEIN (DRK-338): eine
      // Umlagerung schreibt ZWEI Zeilen mit demselben Vorgangstext und
      // entgegengesetztem Vorzeichen. Welche die Quelle ist und welche das
      // Ziel, steht ausschliesslich hier — ohne die Spalte stuende im
      // Artikel-Verlauf zweimal „Umlagerung", einmal −5 und einmal +5.
      lagerortId: b.lagerortId,
    })),
    /** ⚠️ UNBEDINGTE Texte („die neuesten 8") sind die Fehlaussage, gegen die
     *  §5.14.3 gebaut ist: der Hinweis erscheint NUR, wenn die Grenze griff. */
    mehrVorhanden: bu.length > ARTIKEL_VERLAUF_GRENZE,
  };
}

/**
 * Die Helfer-Ansicht eines Artikels (`/a/[artikelId]`): nur Chargen mit Rest,
 * aufsteigend nach Verfall, jede mit Ampel UND Text (§5.17, Punkt 3).
 *
 * DRK-297, Aufgabe 12 (Fixrunde 1: `verteilungJeCharge` statt einer zweiten
 * Kopie der Projektion — siehe `_lib/lesepfade/bestand.ts`) — DIESELBE
 * PROJEKTION WIE `_actions/detail.ts` (Aufgabe 11): Filter auf
 * `restGesamt > 0` statt auf den Handlager-Rest `rest`. Wer vor dem Regal
 * steht und nicht findet, was er sucht, braucht auch die Charge, die
 * VOLLSTAENDIG im Fahrzeug liegt — sonst zeigt der Artikel „kein Bestand",
 * obwohl er im RTW liegt.
 *
 * Die FEFO-Sortierung bleibt unveraendert: `d.chargen` kommt bereits sortiert
 * aus `artikelDetail` (`chargenMitRest`), der Ort aendert daran nichts.
 *
 * IDA-456 — `lagerId` ist das Lager, aus dem am Regal entnommen wird (`entnahmeLager`);
 * `bestand`, `rest`, `fach` und `lager` (Name) beziehen sich auf dieses Lager.
 */
export function artikelDetailHelfer(
  db: Leser, id: string, now: Date = new Date(), lagerId: LagerId = HANDLAGER_ID,
) {
  const d = artikelDetail(db, id, now, lagerId);
  if (!d) return null;
  const schwellen = verfallSchwellen();
  const verteilung = verteilungJeCharge(db, id);

  const cs = d.chargen
    .map((c) => {
      const v = verteilung.get(c.id) ?? { orte: [], restGesamt: 0 };
      const s = verfallStatus(c.verfall, schwellen, now);
      return {
        ...c,
        restGesamt: v.restGesamt,
        orte: v.orte,
        ampel: s.ampel as Ampel,
        text: chargeText(s, c.verfall),
        // IDA-378 — gesperrt fuer die Entnahme; `istAbgelaufen` statt
        // `s.abgelaufen`, weil „ohne Verfall" nie ablaeuft.
        abgelaufen: istAbgelaufen(c.verfall, now),
      };
    })
    // ⚠️ DER FILTER GEHT AUF DIE SUMME UEBER ALLE ORTE, nicht auf den
    // Handlager-Rest `rest` — sonst verschwindet genau die Charge, die
    // vollstaendig im Fahrzeug liegt (derselbe Befund wie in Aufgabe 11).
    .filter((c) => c.restGesamt > 0);
  return {
    id: d.artikel.id, name: d.artikel.name, einheit: d.artikel.einheit,
    fach: lagerId === HANDLAGER_ID ? d.artikel.fach : lagerArtikelVon(lagerArtikelDaten(db, lagerId), id).fach,
    lager: lagerAus(db, lagerId)?.name ?? HANDLAGER_NAME, bestand: d.bestand, chargen: cs,
  };
}

/**
 * DIE ANSICHT DES AUFFUELLENS (`/auffuellen/[artikelId]`) — DRK-313,
 * Codex-Befund P1 zu PR #174.
 *
 * ⚠️ SIE FILTERT NICHT, UND GENAU DARIN UNTERSCHEIDET SIE SICH VON
 * `artikelDetailHelfer`. Dessen `restGesamt > 0` ist fuer die ENTNAHME richtig
 * — was nirgends liegt, kann man nicht mitnehmen. Fuers ANNEHMEN ist er
 * falsch, und zwar auf die teuerste Art: kommt Nachschub aus demselben Los,
 * dessen Vorgaenger ueberall aufgebraucht ist, stuende die vorhandene Charge
 * gar nicht zur Wahl. Die einzige Ausweichform waere „Neue Charge" mit
 * derselben Nummer und demselben Verfall — also genau die zweite, in FEFO
 * nicht unterscheidbare Zeile, gegen die das Umschalten nach der Buchung
 * gebaut ist (`_ui/Auffuellen.tsx`). Ein Filter haette die Falle wieder
 * aufgemacht, durch die andere Tuer.
 *
 * `chargenMitRest` fuehrt die aufgebrauchte Charge ausdruecklich als
 * „Fundstueck" weiter — das ist die Liste, die hier gebraucht wird, und sie
 * kommt bereits FEFO-sortiert.
 *
 * ⚠️ `rest` IST DER HANDLAGER-REST, wie auf dem Entnahmeschirm, und eine `0`
 * ist dort eine AUSSAGE: dieses Los gibt es, hier liegt nichts mehr davon.
 * Die Ampel daneben sagt, ob es ueberhaupt noch eins sein sollte — eine
 * abgelaufene Charge wird nicht versteckt, sondern als abgelaufen gezeigt.
 * Wegzulassen waere hier dieselbe Sorte Fehler wie das Filtern.
 *
 * ⚠️ KEINE `verteilungJeCharge` (anders als `artikelDetailHelfer`). Sie
 * beantwortet „wo liegt das Material?", und das ist die Frage der Entnahme.
 * Wer auffuellt, hat es in der Hand.
 *
 * ⚠️ `aktiv` WIRD MITGEFUEHRT, UND ES FILTERT NICHT (DRK-380). Die Seite
 * rendert einen deaktivierten Artikel weiter — genau wie `/a/<id>` und das
 * Regaletikett, deren Spiegelung sie ist; ein `null` hier machte aus einem
 * gescannten Regal-QR eine Sackgasse fuer Material, das physisch da ist.
 * Gesperrt wird nur die BUCHUNG, und dafuer braucht die Insel das Feld.
 */
export function artikelDetailAuffuellen(db: Leser, id: string, now: Date = new Date()) {
  const d = artikelDetail(db, id, now);
  if (!d) return null;
  const schwellen = verfallSchwellen();
  const cs = d.chargen.map((c) => {
    const s = verfallStatus(c.verfall, schwellen, now);
    return {
      id: c.id, chargenNr: c.chargenNr, verfall: c.verfall, rest: c.rest,
      ampel: s.ampel as Ampel, text: chargeText(s, c.verfall),
    };
  });
  return {
    id: d.artikel.id, name: d.artikel.name, einheit: d.artikel.einheit,
    fach: d.artikel.fach, aktiv: d.artikel.aktiv, bestand: d.bestand, chargen: cs,
  };
}
