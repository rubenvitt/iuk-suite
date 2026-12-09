/**
 * ZWEI GETRENNTE VERFALLSQUELLEN, und sie bleiben getrennt (§5.6.2).
 *
 * CHARGEN-VERFALL (`verfallListe`) rechnet den Rest je Charge NUR IM HANDLAGER.
 * Die Begruendung steht im Alt-Quelltext (`queries.ts:192-194`): eine komplett
 * aufs Fahrzeug umgelagerte abgelaufene Charge erschiene sonst hier, und der
 * Aussondern-Knopf — der ausschliesslich den Handlager-Rest bucht — wuerde
 * REPRODUZIERBAR FEHLSCHLAGEN. Dieselbe Bindung gilt fuer die KPIs (T44).
 * Die Verfall-SEITE liest seit IDA-379 `verfallSeitenListe`: dieselbe Liste,
 * dazu abgelaufene Chargen, die nur noch draussen liegen — dort ohne Knopf.
 *
 * LAGERORT-VERFALL (`lagerortVerfallListe`, `verfallFuerLagerort`) traegt je
 * (Lagerort, Artikel) genau EINEN Wert: DAS FRUEHESTE DATUM, DAS IM FAHRZEUG AUF
 * EINER PACKUNG STEHT — nicht die Charge. Er ist die Kompensation dafuer, dass
 * `korrekturAufLagerort` die Charge RAET (§5.3.3, §4.11). Wer das Verfall-Feld im
 * Zaehlschritt als redundant streicht („die Charge hat doch einen Verfall"),
 * zerstoert diese Kompensation lautlos.
 *
 * BEIDE nehmen `Leser`, nicht `DB` (Festlegung H11): sie rufen `quelleAufloeser`
 * nicht und laufen ausschliesslich ueber `select()` — `checkAbschluss` (Teil 4)
 * ruft `verfallFuerLagerort` NACH dem Schreiben in derselben Transaktion (§5.6.3).
 *
 * Kein "use client", kein Icon-Import.
 */
import { eq } from "drizzle-orm";
import {
  artikel, chargen, fachVerfall, lagerorte, lagerortVerfall, sollPositionen,
} from "../../_db/schema";
import { verfallStatus, verfallSchwellen, type Ampel } from "../domain/verfall";
import { HANDLAGER_ID, type Einheitenart, type LagerId } from "../konstanten";
import { chargeText } from "../format";
import { eindeutigeLabels, zaehlOrtLabel } from "../inventurOrt";
import { restJeChargeJeOrtImBereich, restJeChargeUndOrtAlle, type Leser } from "./bestand";
import { lagerOrte, ortStamm } from "./orte";
import { lagerListe } from "./lager";
import { positionsFolge } from "../positionen";

/**
 * DRK-339 — EIN LIEGEPLATZ DER CHARGE IM HANDLAGER, fertig beschriftet.
 *
 * ⚠️ `name` IST DIE BESCHRIFTUNG, NICHT DER STAMMNAME. Die Wurzel heisst in
 * den Stammdaten „Handlager" — auf dieser Karte, die „Chargen im Handlager"
 * ueberschrieben ist, saegte ein Chip „Handlager: 5" neben „Schrank 1: 3"
 * genau die Frage ab, die er beantworten soll: er klaenge nach dem ganzen
 * Bereich statt nach „in keinem Schrank". DRK-337 hat fuer diesen Ort bereits
 * ein Wort entschieden, und es ist dasselbe Wort wie in der Zaehlauswahl —
 * `zaehlOrtLabel`, nicht eine zweite Schreibweise daneben.
 *
 * ⚠️ UND SIE IST EINDEUTIG, weil an ihr eine BUCHUNG haengt (Codex-Befund zu
 * PR #173). Zwei Schraenke duerfen heute gleich heissen, und ein Schrank
 * namens „Nicht zugeordnet" kollidiert mit der Wurzel — in der Ortswahl
 * stuenden dann zwei optisch identische Zeilen „nur Nicht zugeordnet (4
 * Stk.)", und wer danebengreift, bucht den falschen Ort leer. Dieselbe
 * Verwechslung und dieselbe Abhilfe wie in der Zaehlauswahl: `eindeutigeLabels`
 * haengt die Kennung an, aber nur dort, wo ein Name doppelt vorkommt.
 */
export type VerfallOrt = {
  id: string; name: string; menge: number; zugangshinweis: string | null;
};

export type VerfallEintrag = {
  chargeId: string; chargenNr: string; verfall: string; rest: number;
  ampel: Ampel; abgelaufen: boolean; text: string;
  artikelId: string; artikelName: string; einheit: string; fach: string;
  /**
   * DRK-339 — WO im Handlager die Charge liegt, in der fachlichen Reihenfolge
   * von `handlagerOrte` (Wurzel zuerst, dann `sortierung`). Nie leer: ein
   * Eintrag ohne positiven Liegeplatz steht gar nicht in der Liste.
   */
  orte: VerfallOrt[];
};

/**
 * Chargen mit HANDLAGER-Rest > 0, deren Ampel nicht gruen ist.
 * DREI Raenge: abgelaufen (0), rot (1), gelb (2); Zweitkriterium `verfall`.
 *
 * ⚠️ Benutzt `restJeChargeJeOrtImBereich(db, handlagerOrte(db))` aus DRK-339 — KEINE
 * eigene Summierung. Eine zweite Aufsummierung derselben Zahl liefe auseinander
 * und beide Wege saehen fuer sich plausibel aus.
 *
 * ⚠️ `rest` IST DIE SUMME DER LIEGEPLAETZE, nicht eine zweite Abfrage daneben
 * (DRK-339). Der Knopf in der Zeile bucht Ort fuer Ort und laesst einen Ort
 * mit Saldo <= 0 aus; stuende ueber ihm eine Zahl aus einer Abfrage, die
 * anders zaehlt, wiche die Ankuendigung von der Wirkung ab — still, und nur in
 * genau dem Datenzustand, den niemand herstellt, um ihn anzusehen.
 */
export function verfallListe(
  db: Leser, now: Date = new Date(), lagerId: LagerId = HANDLAGER_ID,
): VerfallEintrag[] {
  const schwellen = verfallSchwellen();
  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  // IDA-454: je Lager; ohne Angabe der Handlager wie bisher (Kachel, Fälligkeiten).
  const bereich = lagerOrte(db, lagerId);
  const rest = restJeChargeJeOrtImBereich(db, bereich);
  const stamm = ortStamm(db);
  /**
   * ⚠️ EINMAL UEBER DEN GANZEN BEREICH, nicht je Charge ueber ihre Orte. Die
   * Mehrdeutigkeit ist eine Eigenschaft der ORTSMENGE; berechnete man sie je
   * Zeile neu, truege derselbe Schrank mal seine Kennung und mal nicht — je
   * nachdem, wo sonst noch etwas liegt. Dass eine Kennung auch dann erscheint,
   * wenn der kollidierende Schrank von DIESER Charge nichts traegt, ist der
   * Preis dafuer und die sichere Richtung.
   */
  const beschriftung = new Map(
    eindeutigeLabels(
      // `schluessel` ist hier die rohe Kennung und NICHT der Auswahlwert der
      // Inventur (DRK-371): diese Beschriftungen stehen neben dem Verlauf, der
      // ebenfalls die rohe Kennung zeigt. Ein `ort:`-Praefix waere hier eine
      // zweite Schreibweise derselben Sache.
      bereich.map((id) => ({ id, schluessel: id, label: zaehlOrtLabel(id, stamm.get(id)?.name) })),
    ).map((o) => [o.id, o.label]),
  );
  const eintraege: VerfallEintrag[] = [];
  for (const c of db.select().from(chargen).all()) {
    const jeOrt = rest.get(c.id);
    // aufgebraucht, nur im Fahrzeug — oder nirgends mit positivem Saldo
    if (!jeOrt || jeOrt.size === 0) continue;
    const s = verfallStatus(c.verfall, schwellen, now);
    if (s.ampel === "gruen") continue;          // schliesst die Pseudo-Charge mit ein
    const a = arts.get(c.artikelId);
    if (!a) continue;
    // `bereich` ist bereits die fachliche Reihenfolge (`domain/orte.ts`) —
    // diese Schleife uebernimmt sie, statt eine zweite zu erfinden.
    const orte: VerfallOrt[] = [];
    for (const ortId of bereich) {
      const menge = jeOrt.get(ortId);
      if (menge === undefined) continue;
      const o = stamm.get(ortId);
      orte.push({
        id: ortId,
        name: beschriftung.get(ortId) ?? ortId,
        menge,
        zugangshinweis: o?.zugangshinweis ?? null,
      });
    }
    eintraege.push({
      chargeId: c.id, chargenNr: c.chargenNr, verfall: c.verfall,
      rest: orte.reduce((summe, o) => summe + o.menge, 0),
      ampel: s.ampel, abgelaufen: s.abgelaufen, text: chargeText(s, c.verfall),
      artikelId: a.id, artikelName: a.name, einheit: a.einheit, fach: a.fach,
      orte,
    });
  }
  return eintraege.sort(nachDringlichkeit);
}

function nachDringlichkeit(
  x: Pick<VerfallEintrag, "abgelaufen" | "ampel" | "verfall">,
  y: Pick<VerfallEintrag, "abgelaufen" | "ampel" | "verfall">,
): number {
  const rang = (e: Pick<VerfallEintrag, "abgelaufen" | "ampel">) =>
    (e.abgelaufen ? 0 : e.ampel === "rot" ? 1 : 2);
  return rang(x) - rang(y) || x.verfall.localeCompare(y.verfall);
}

/**
 * IDA-379 — EIN ORT AUSSERHALB DES HANDLAGERS, an dem die Charge liegt: eine
 * Einheit, die Entnahmebox. Fuer „liegt ausserdem in: KTW 1 (6)".
 *
 * `typ` traegt der Eintrag, weil der Link daran haengt (`ortHref`, eine
 * Einheit liegt unter `/verwaltung/fahrzeuge/…`, die Box nicht).
 */
export type VerfallAussenOrt = {
  id: string; name: string; menge: number; typ: "lager" | "fahrzeug";
};

/**
 * Ein Eintrag der Verfall-SEITE: der Eintrag von `verfallListe` plus die Orte
 * ausserhalb des Handlagers.
 *
 * ⚠️ `orte` DARF HIER LEER SEIN, anders als in `verfallListe`: eine
 * abgelaufene Charge, die nur noch draussen liegt, steht mit `rest: 0` und
 * `orte: []` in der Liste. An ihr gibt es im Handlager nichts auszubuchen.
 */
export type VerfallSeitenEintrag = VerfallEintrag & { draussen: VerfallAussenOrt[] };

/**
 * IDA-379 — DIE CHARGEN DER VERFALL-SEITE: `verfallListe` UND die abgelaufenen
 * Chargen, die nur noch ausserhalb des Handlagers liegen.
 *
 * ⚠️ WARUM NICHT EINFACH `verfallListe` ERWEITERN. Sie ist die Handlager-Liste,
 * und an ihr haengen die Kachel „abgelaufen — aussondern nötig"
 * (`kennzahlen`) und die Faelligkeiten des Portals („wo: Handlager"). Beide
 * meinen Material, das man im Handlager ausbucht; eine Charge mit
 * Handlager-Rest 0 dort mitzuzaehlen, behauptete Arbeit, die der
 * Aussondern-Knopf nicht tun kann. Die Kachel zaehlt deshalb weiter genau die
 * Zeilen mit Knopf.
 *
 * ⚠️ UND WARUM UEBERHAUPT. Bis IDA-379 fehlte eine abgelaufene Charge mit
 * Handlager-Rest 0 auf der Seite ganz, waehrend die Artikel-Schublade zugleich
 * „abgelaufen: Entnahmebox 6, KTW 1 6" zeigte — fuer den Lagerwart sah das aus
 * wie „nichts abgelaufen". Die Orte kommen aus DERSELBEN Zahl wie in der
 * Schublade (`restJeChargeUndOrtAlle`, Schwester von `restJeChargeUndOrt`),
 * NICHT aus den gemeldeten Verfaellen in `lagerort_verfall`: die tragen je
 * (Ort, Artikel) ein Datum, keine Charge.
 *
 * ⚠️ NUR ABGELAUFENE kommen so dazu. Eine draussen bald faellige Charge ist
 * eine Sache des naechsten Checks an der Einheit; abgelaufenes Material muss
 * jemand wegraeumen, egal wo es liegt.
 *
 * Die Reihenfolge der Orte draussen: `sortierung`, dann Name — wie in
 * `verteilungJeCharge`.
 */
export function verfallSeitenListe(
  db: Leser, now: Date = new Date(), lagerId: LagerId = HANDLAGER_ID,
): VerfallSeitenEintrag[] {
  const imHandlager = verfallListe(db, now, lagerId);
  const bereich = new Set(lagerOrte(db, lagerId));
  const verteilung = restJeChargeUndOrtAlle(db);
  const stamm = ortStamm(db);

  const draussenVon = (chargeId: string): VerfallAussenOrt[] =>
    [...(verteilung.get(chargeId) ?? new Map<string, number>()).entries()]
      .filter(([ortId]) => !bereich.has(ortId))
      .map(([ortId, menge]): VerfallAussenOrt => {
        const o = stamm.get(ortId);
        return {
          id: ortId, name: o?.name ?? ortId, menge,
          // Ein unbekannter Ort ist keine Einheit — `lager` gibt ihm keinen
          // geratenen Link (`ortHref`).
          typ: o?.typ ?? "lager",
        };
      })
      .sort((a, b) =>
        (stamm.get(a.id)?.sortierung ?? 0) - (stamm.get(b.id)?.sortierung ?? 0)
        || a.name.localeCompare(b.name, "de"));

  const eintraege: VerfallSeitenEintrag[] = imHandlager.map((e) => ({
    ...e, draussen: draussenVon(e.chargeId),
  }));
  /**
   * IDA-454 — DIE ZEILEN „NUR NOCH DRAUSSEN" STEHEN NUR IN DER HANDLAGER-SICHT, und nur, wenn
   * KEIN Lager mehr einen Rest traegt. Sonst stuende jede abgelaufene Charge des einen Lagers in
   * der Sicht des anderen noch einmal, ohne Knopf; in ihrem eigenen Lager steht sie mit Knopf.
   */
  if (lagerId !== HANDLAGER_ID) return eintraege.sort(nachDringlichkeit);
  const inEinemLager = new Set(lagerListe(db).flatMap((l) => lagerOrte(db, l.id)));
  const gesehen = new Set(imHandlager.map((e) => e.chargeId));
  const schwellen = verfallSchwellen();
  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  for (const c of db.select().from(chargen).all()) {
    if (gesehen.has(c.id)) continue;
    const s = verfallStatus(c.verfall, schwellen, now);
    if (!s.abgelaufen) continue;
    const draussen = draussenVon(c.id);
    if (draussen.length === 0) continue;               // aufgebraucht oder ausgesondert
    if (draussen.some((o) => inEinemLager.has(o.id))) continue; // steht in der Sicht jenes Lagers
    const a = arts.get(c.artikelId);
    if (!a) continue;
    eintraege.push({
      chargeId: c.id, chargenNr: c.chargenNr, verfall: c.verfall, rest: 0,
      ampel: s.ampel, abgelaufen: true, text: chargeText(s, c.verfall),
      artikelId: a.id, artikelName: a.name, einheit: a.einheit, fach: a.fach,
      orte: [], draussen,
    });
  }
  return eintraege.sort(nachDringlichkeit);
}

export type LagerortVerfallZeile = {
  lagerortId: string; lagerortName: string; lagerortKennung: string | null;
  /**
   * DRK-377 — die Liste fuehrt seit der Entkopplung vom Soll nicht mehr nur
   * Einheiten: die Entnahmebox ist ein LAGER und traegt jetzt ebenfalls
   * gemeldete Verfaelle.
   *
   * ⚠️ OHNE DIESES FELD IST DIE ZEILE NICHT RICHTIG DARSTELLBAR, und der
   * Fehler waere still. `einheitenart` ist an einem Lager nicht „noch nicht
   * zugeordnet", sondern gegenstandslos (`standortMeta`, `_lib/konstanten.ts`)
   * — die Box stuende sonst als Einheit da, bei der jemand die Zuordnung
   * vergessen hat. Und ihr Blatt liegt nicht unter `/verwaltung/fahrzeuge/…`,
   * ein Link dorthin ergaebe ein 404.
   */
  lagerortTyp: "lager" | "fahrzeug";
  /**
   * DRK-309 — Fahrzeug oder Tasche, `null` heisst „noch nicht zugeordnet".
   *
   * ⚠️ EINE TASCHE TRAEGT KEINE KENNUNG, und `lagerortKennung` ist in dieser
   * Liste die einzige Angabe neben dem Namen. Ohne die Art stand fuer sie in
   * der Verfallsuebersicht also nur ein Name — zwischen zwei aehnlich
   * benannten Einheiten nicht zu unterscheiden, und ueber „tasche" nicht zu
   * finden.
   */
  lagerortEinheitenart: Einheitenart | null;
  artikelId: string; artikelName: string; einheit: string;
  verfall: string; erfasstAt: Date; ampel: Ampel; abgelaufen: boolean; text: string;
  /**
   * IDA-412: liegt der Artikel in MEHREREN Fächern, das Datum je Fach (Fach-Reihenfolge, früheste
   * zuerst bei gleichem Fach). Leer bei einem einzigen Fach — dort ist das Fach die Zeile selbst.
   */
  faecher: FachVerfallAnzeige[];
};

export type FachVerfallAnzeige = {
  sollPositionId: string; fachLabel: string;
  /** `null` = für dieses Fach nichts eigenes gemeldet; es gilt das Datum der Einheit. */
  verfall: string | null;
  text: string; ampel: Ampel | null;
};

/**
 * IDA-412 — das Fachdetail je (Einheit, Artikel): aktive Positionen mit ihrem Datum. Nur für Artikel
 * mit MEHR ALS EINEM aktiven Fach; bei einem einzigen sagt die Einheitszeile schon alles.
 */
export function fachVerfallJeArtikel(
  db: Leser, lagerortId: string | null, now: Date = new Date(),
): Map<string, FachVerfallAnzeige[]> {
  const schwellen = verfallSchwellen();
  const positionen = (lagerortId
    ? db.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, lagerortId)).all()
    : db.select().from(sollPositionen).all()
  ).filter((p) => !p.entfernt);
  const daten = new Map(db.select().from(fachVerfall).all().map((z) => [z.sollPositionId, z.verfall]));
  const gruppen = new Map<string, typeof positionen>();
  for (const p of positionen) {
    const k = fachSchluessel(p.fahrzeugId, p.artikelId);
    gruppen.set(k, [...(gruppen.get(k) ?? []), p]);
  }
  const ergebnis = new Map<string, FachVerfallAnzeige[]>();
  for (const [k, liste] of gruppen) {
    if (liste.length < 2) continue;
    ergebnis.set(k, liste
      .sort(positionsFolge)
      .map((p) => {
        const v = daten.get(p.id) ?? null;
        if (!v) return { sollPositionId: p.id, fachLabel: p.fachLabel, verfall: null, text: "—", ampel: null };
        const s = verfallStatus(v, schwellen, now);
        return { sollPositionId: p.id, fachLabel: p.fachLabel, verfall: v, text: chargeText(s, v), ampel: s.ampel };
      }));
  }
  return ergebnis;
}

/** Schlüssel für `fachVerfallJeArtikel`. */
export const fachSchluessel = (lagerortId: string, artikelId: string) => `${lagerortId}\u0000${artikelId}`;

/**
 * IDA-412 — das gemeldete Datum je aktivem FACH einer Einheit (sollPositionId → „YYYY-MM").
 * Ein Fach ohne eigene Zeile fehlt; dort gilt das Datum der Einheit (`verfallFuerLagerort`).
 */
export function fachVerfallFuerLagerort(db: Leser, lagerortId: string): Map<string, string> {
  const aktiv = new Set(db.select().from(sollPositionen)
    .where(eq(sollPositionen.fahrzeugId, lagerortId)).all()
    .filter((p) => !p.entfernt).map((p) => p.id));
  return new Map(db.select().from(fachVerfall).all()
    .filter((z) => aktiv.has(z.sollPositionId))
    .map((z) => [z.sollPositionId, z.verfall]));
}

/**
 * Die im Fahrzeug gemeldeten Verfaelle.
 *
 * ⚠️ VIER Raenge (inkl. gruen) und ein DRITTES Kriterium `lagerortName` — anders
 * als `verfallListe`, und das ist Absicht: dieselbe Ampel taucht hier ueber
 * mehrere Fahrzeuge verteilt auf.
 *
 * ⚠️ „Die im Fahrzeug gemeldeten" IST SEIT DRK-377 ZU ENG. Die Liste gibt
 * zurueck, was in `lagerort_verfall` steht, und seit die Tabelle nicht mehr
 * ans Soll gebunden ist, steht dort auch die Entnahmebox: ein Verfall, der mit
 * dem Material aus einer Einheit in die Kiste gewandert ist. Wer hier auf
 * `typ = "fahrzeug"` filtert, macht abgelaufenes Material in der Kiste wieder
 * unsichtbar — genau das, was DRK-377 beheben sollte.
 */
export function lagerortVerfallListe(
  db: Leser,
  opts: { nurWarnend?: boolean; lagerortId?: string } = {},
  now: Date = new Date(),
): LagerortVerfallZeile[] {
  const schwellen = verfallSchwellen();
  const orte = new Map(db.select().from(lagerorte).all().map((l) => [l.id, l]));
  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  const rows = opts.lagerortId
    ? db.select().from(lagerortVerfall)
        .where(eq(lagerortVerfall.lagerortId, opts.lagerortId)).all()
    : db.select().from(lagerortVerfall).all();
  const faecher = fachVerfallJeArtikel(db, opts.lagerortId ?? null, now);

  const zeilen: LagerortVerfallZeile[] = [];
  for (const r of rows) {
    const s = verfallStatus(r.verfall, schwellen, now);
    if (opts.nurWarnend && s.ampel === "gruen") continue;
    const ort = orte.get(r.lagerortId);
    const a = arts.get(r.artikelId);
    if (!ort || !a) continue;
    zeilen.push({
      lagerortId: ort.id, lagerortName: ort.name, lagerortKennung: ort.kennung,
      lagerortTyp: ort.typ,
      lagerortEinheitenart: ort.einheitenart,
      artikelId: a.id, artikelName: a.name, einheit: a.einheit,
      verfall: r.verfall, erfasstAt: r.erfasstAt,
      ampel: s.ampel, abgelaufen: s.abgelaufen, text: chargeText(s, r.verfall),
      faecher: faecher.get(fachSchluessel(r.lagerortId, r.artikelId)) ?? [],
    });
  }
  const rang = (z: LagerortVerfallZeile) =>
    z.abgelaufen ? 0 : z.ampel === "rot" ? 1 : z.ampel === "gelb" ? 2 : 3;
  return zeilen.sort(
    (x, y) =>
      rang(x) - rang(y) ||
      x.verfall.localeCompare(y.verfall) ||
      x.lagerortName.localeCompare(y.lagerortName),
  );
}

export type VerfallAmLagerort = {
  artikelId: string; verfall: string; erfasstAt: Date;
  ampel: Ampel; abgelaufen: boolean; text: string;
};

/**
 * Die gemeldeten Verfaelle EINES Lagerorts, je Artikel HOECHSTENS einer
 * (Unique-Index `idx_lagerort_verfall_ort_artikel`). Leer = nichts gepflegt.
 *
 * ⚠️ Diese Funktion liegt hier und nicht bei den Schreibpfaden, obwohl die
 * Alt-Anwendung sie in `db/lagerort-verfall.ts` fuehrt (Festlegung H4): sie LIEST.
 * `_lib/schreibpfade/lagerortVerfall.ts` behaelt `setzeVerfall`,
 * `loescheVerfallEintrag` und `loescheVerfallFuer`.
 */
export function verfallFuerLagerort(
  db: Leser, lagerortId: string, now: Date = new Date(),
): Map<string, VerfallAmLagerort> {
  const schwellen = verfallSchwellen();
  const rows = db.select().from(lagerortVerfall)
    .where(eq(lagerortVerfall.lagerortId, lagerortId)).all();
  return new Map(rows.map((r) => {
    const s = verfallStatus(r.verfall, schwellen, now);
    return [r.artikelId, {
      artikelId: r.artikelId, verfall: r.verfall, erfasstAt: r.erfasstAt,
      ampel: s.ampel, abgelaufen: s.abgelaufen, text: chargeText(s, r.verfall),
    }];
  }));
}
