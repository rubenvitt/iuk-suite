/**
 * Der gemeinsame Kern jedes Checks — Helfer-Check (`_actions/check.ts`, Funktion
 * `checkAbschluss`) und Verwaltungscheck. Kein "use server", kein "use client".
 *
 * Alles hier läuft transaktions-FREI im `tx` des Aufrufers und WIRFT bei einer
 * Eingabe, die die Oberfläche nie erzeugt (fremde Position, fremdes Gerät …).
 * Ein Wurf rollt die ganze Transaktion zurück; ein Rückgabewert täte das nicht.
 *
 * NICHT hier: Riegel, Ergebnisform und Rückmeldung — die sind je Action eigen.
 * Ebenso das, was nur der Helfer-Check kennt (Nachfüll- und Box-Wunsch je
 * Position, Plomben ABLESEN im Kurzcheck).
 */
import { and, eq, isNull } from "drizzle-orm";
import {
  bzGeraete, checks, geraete, lagerorte, maengel, newId, o2Flaschen, o2Messungen, plomben, sollPositionen,
} from "../../_db/schema";
import { CHECK_MESSUNG, ZUSTAND_DEFEKT, type Zustand } from "../konstanten";
import { istErsteHilfeKasten } from "../domain/fahrzeugpruefung";
import { objektAblauf } from "../domain/geraet";
import { ablaufNachEingabe, monatText, monatVon } from "../domain/kastenAblauf";
import { o2Status } from "../domain/o2";
import { istAbgelaufen } from "../domain/verfall";
import { fmtVerfallLang } from "../format";
import { SONSTIGES, ortsartAus, PUNKT_O2_ABGELAUFEN, punktFuerGeraet } from "../maengel/checkliste";
import { legeMangelAn, offenerMangelZuGeraet, type NeuerMangel } from "../maengel/daten";
import type {
  CheckBzRoh, CheckFlascheRoh, CheckFremdesGeraetRoh, CheckGeraetRoh, CheckPlombeRoh,
} from "../checkErgebnis";
import type { Quelle, Tx } from "./abbuchung";

/** Eine Soll-Position der Einheit, OHNE Grabsteine (`entfernt`) — die filtert der Aufrufer. */
export type SollRow = typeof sollPositionen.$inferSelect;

/** Die gezählten Fächer EINES Artikels. Der Fahrzeugbestand ist je (Artikel, Lagerort), nicht je Fach. */
export type ZaehlGruppe = {
  artikelId: string;
  positionen: string[];
  sollSumme: number;
  istSumme: number;
  /**
   * Summe von „OK bis" über die Fächer (ein Fach ohne Bereich zählt mit seinem
   * Soll). Nur gesetzt, wenn wenigstens ein Fach einen Bereich hat — wie
   * `sollMax` an der Position im Ergebnis-JSON.
   */
  sollMax?: number;
};

/**
 * Fasst die gezählten Positionen je Artikel zusammen.
 *
 * IDA-222 — EIN ARTIKEL WIRD GANZ ODER GAR NICHT GEZÄHLT. Der Abgleich setzt den
 * Bestand je Artikel auf die Summe der gezählten Fächer. Fehlt eines, wäre das
 * eine Teilsumme — und die Korrekturbuchung landet unwiderruflich im Journal.
 */
export function gruppiereZaehlung(
  sollRows: SollRow[],
  positionen: { sollPositionId: string; ist: number }[],
): Map<string, ZaehlGruppe> {
  const byId = new Map(sollRows.map((s) => [s.id, s]));
  const gruppen = new Map<string, ZaehlGruppe & { mitBereich: boolean; obergrenze: number }>();
  const gesehen = new Set<string>();
  for (const p of positionen) {
    const row = byId.get(p.sollPositionId);
    // WURF 1 von 4 (§7.3, Riegelfall — nicht „erwartbar", sondern „manipuliert").
    if (!row) throw new Error("Soll-Position gehört nicht zu diesem Fahrzeug");
    // Derselbe Riegelfall: doppelt zählte das Ist doppelt, und die Fächerzahl unten stimmte trotzdem.
    if (gesehen.has(row.id)) throw new Error("Soll-Position wurde doppelt gezählt");
    gesehen.add(row.id);
    const g = gruppen.get(row.artikelId) ?? {
      artikelId: row.artikelId, positionen: [], sollSumme: 0, istSumme: 0, mitBereich: false, obergrenze: 0,
    };
    const bereich = row.sollMax != null && row.sollMax > row.soll;
    g.positionen.push(row.id);
    g.sollSumme += row.soll;
    g.istSumme += p.ist;
    g.obergrenze += bereich ? row.sollMax! : row.soll;
    g.mitBereich ||= bereich;
    gruppen.set(row.artikelId, g);
  }
  const ergebnis = new Map<string, ZaehlGruppe>();
  for (const { mitBereich, obergrenze, ...g } of gruppen.values()) {
    const alle = sollRows.filter((r) => r.artikelId === g.artikelId).length;
    if (g.positionen.length !== alle) {
      throw new Error("Ein Artikel wurde nur in einem Teil seiner Fächer gezählt");
    }
    ergebnis.set(g.artikelId, mitBereich ? { ...g, sollMax: obergrenze } : g);
  }
  return ergebnis;
}

/** Eine Geräteantwort aus dem Check. `selbsttest` zählt nur bei einem Gerät mit dieser Frage (IDA-411). */
export type GeraetAntwort = {
  geraetId: string;
  vorhanden: boolean;
  zustand?: Zustand;
  bemerkung?: string;
  selbsttest?: boolean;
  /** IDA-461: das Ablaufdatum vom Etikett („YYYY-MM"); geschrieben nur bei einem Gerät vom Typ „Objekt". */
  ablauf?: string;
};

/**
 * Geräte an der Einheit (standort-basiert): nur Geräte, die wirklich HIER
 * stehen. Zustand und Bemerkung als Snapshot.
 *
 * IDA-377 — „fehlt", „Defekt" und ein durchgefallener Selbsttest WERDEN EIN
 * MANGEL, ohne weiteren Handgriff: am Gerät, unter Mängel und im Sofort-Push
 * wie jede andere Meldung. Ist zu diesem Gerät schon einer offen, bleibt es bei
 * dem einen.
 *
 * IDA-461 — DER ERSTE-HILFE-KASTEN HAT EIN ABLAUFDATUM. Ein abgelesener Monat wird an das Gerät
 * geschrieben (letzter Tag des Monats), und ein abgelaufener Kasten ist ein Mangel wie ein defekter.
 * Erkannt wird der Kasten am Namen (`istErsteHilfeKasten`), wie bei jedem Check eines Fahrzeugs; andere
 * Objekte mit Ablaufdatum bleiben, wie sie waren — der Check fragt sie nicht danach.
 */
export function bucheGeraeteAntworten(
  tx: Tx,
  a: {
    fahrzeug: Pick<typeof lagerorte.$inferSelect, "id" | "typ" | "einheitenart">;
    antworten: GeraetAntwort[];
    quelle: NeuerMangel["quelle"];
    checkId: string;
  },
): { ergebnis: CheckGeraetRoh[]; auffaellig: number; gemeldet: number } {
  let auffaellig = 0;
  let gemeldet = 0;
  const geraeteHier = new Map(
    tx.select({
      id: geraete.id, selbsttest: geraete.selbsttest, typ: geraete.typ, name: geraete.name,
      ablaufdatum: geraete.ablaufdatum,
    }).from(geraete).where(eq(geraete.lagerortId, a.fahrzeug.id)).all().map((g) => [g.id, g]),
  );
  const ortsart = ortsartAus(a.fahrzeug);
  const jetzt = new Date();
  const ergebnis = a.antworten.map((e): CheckGeraetRoh => {
    const g = geraeteHier.get(e.geraetId);
    if (!g) throw new Error("Gerät gehört nicht zu diesem Fahrzeug");   // WURF 2
    const selbsttest = e.vorhanden && g.selbsttest === true ? e.selbsttest : undefined;
    const selbsttestDurchgefallen = selbsttest === false;
    // IDA-461: nur am vorhandenen Objekt — ein Medizingerät führt MTK, kein Ablaufdatum.
    const istKasten = g.typ === "objekt" && istErsteHilfeKasten(g.name);
    const ablauf = e.vorhanden && istKasten ? ablaufNachEingabe(g.ablaufdatum, e.ablauf) : g.ablaufdatum;
    const ablaufNeu = ablauf !== g.ablaufdatum && ablauf !== null;
    if (ablaufNeu) tx.update(geraete).set({ ablaufdatum: ablauf }).where(eq(geraete.id, g.id)).run();
    const abgelaufen = e.vorhanden && istKasten && objektAblauf(ablauf, jetzt).ueberfaellig;
    if (!e.vorhanden || e.zustand === ZUSTAND_DEFEKT || selbsttestDurchgefallen || abgelaufen) {
      auffaellig++;
      if (!offenerMangelZuGeraet(tx, e.geraetId)) {
        legeMangelAn(tx, {
          lagerortId: a.fahrzeug.id,
          punkte: [punktFuerGeraet(ortsart, !e.vorhanden)],
          // IDA-411: ein durchgefallener Selbsttest sagt es selbst, die Bemerkung steht dahinter.
          beschreibung: selbsttestDurchgefallen
            ? ["Selbsttest nicht bestanden", e.bemerkung].filter(Boolean).join(" — ")
            : abgelaufen
              ? [`Abgelaufen, galt bis ${monatText(monatVon(ablauf))}`, e.bemerkung].filter(Boolean).join(" — ")
              : e.bemerkung || null,
          melderName: null,
          quelle: a.quelle,
          fotos: 0,
          jetzt,
          geraetId: e.geraetId,
          checkId: a.checkId,
        });
      }
      gemeldet++;
    }
    return {
      geraetId: e.geraetId, vorhanden: e.vorhanden,
      zustand: e.zustand ?? null, bemerkung: e.bemerkung ?? null,
      ...(selbsttest !== undefined ? { selbsttest } : {}),
      ...(ablaufNeu ? { ablaufGesetzt: ablauf } : {}),
      ...(abgelaufen ? { abgelaufen: true } : {}),
    };
  });
  return { ergebnis, auffaellig, gemeldet };
}

/** IDA-447: der Satz, mit dem ein falsches Gerät unter Mängel steht. */
export const falschesGeraetText = (name: string, ort: string) => `Falsches Gerät: ${name} gehört zu ${ort}`;

/**
 * IDA-447 — EIN GERÄT EINER ANDEREN EINHEIT, im Check gescannt. Es wird NICHT umgebucht
 * (Entscheidung 05.12.2026): wo es hingehört, entscheidet die Verwaltung. Gemeldet wird es als Mangel
 * an DIESER Einheit — dort liegt es — mit dem Gerät verknüpft, damit es auch an seiner Seite steht.
 * Steht dieselbe Meldung schon offen, kommt keine zweite dazu.
 *
 * ⚠️ NUR EIN AKTIVES GERÄT, DAS NICHT HIER STEHT. Ein Gerät dieser Einheit ist kein falsches (es
 * wurde inzwischen umgesetzt, oder die Nutzlast ist gebaut): es wird still übergangen. Ein
 * unbekanntes wirft und rollt den Check zurück wie jede fremde Kennung.
 */
export function bucheFremdeGeraete(
  tx: Tx,
  a: {
    fahrzeug: Pick<typeof lagerorte.$inferSelect, "id" | "typ" | "einheitenart">;
    geraetIds: string[];
    quelle: NeuerMangel["quelle"];
    checkId: string;
  },
): { ergebnis: CheckFremdesGeraetRoh[]; gemeldet: number } {
  const ergebnis: CheckFremdesGeraetRoh[] = [];
  for (const geraetId of new Set(a.geraetIds)) {
    const g = tx.select({ id: geraete.id, name: geraete.name, lagerortId: geraete.lagerortId, aktiv: geraete.aktiv })
      .from(geraete).where(eq(geraete.id, geraetId)).get();
    if (!g || !g.aktiv) throw new Error("Gerät nicht gefunden");
    if (g.lagerortId === a.fahrzeug.id) continue;
    const ort = tx.select({ name: lagerorte.name }).from(lagerorte).where(eq(lagerorte.id, g.lagerortId)).get()?.name
      ?? "einem anderen Ort";
    const beschreibung = falschesGeraetText(g.name, ort);
    const offen = tx.select({ id: maengel.id }).from(maengel)
      .where(and(eq(maengel.lagerortId, a.fahrzeug.id), eq(maengel.geraetId, g.id),
        eq(maengel.beschreibung, beschreibung), isNull(maengel.erledigtAt)))
      .get();
    if (!offen) {
      legeMangelAn(tx, {
        lagerortId: a.fahrzeug.id,
        punkte: [SONSTIGES],
        beschreibung,
        melderName: null,
        quelle: a.quelle,
        fotos: 0,
        jetzt: new Date(),
        geraetId: g.id,
        checkId: a.checkId,
      });
    }
    ergebnis.push({ geraetId: g.id, name: g.name, ort });
  }
  return { ergebnis, gemeldet: ergebnis.length };
}

/**
 * IDA-433 — BZ-Geräte im Check: geprüft wird nur „da". Ein fehlendes Gerät zählt als auffällig und
 * wird als Mangel an der Einheit gemeldet, mit seinem Namen in der Beschreibung. Steht derselbe Satz
 * dort schon offen, kommt kein zweiter dazu — dieselbe Regel wie bei den Geräten (IDA-377).
 *
 * ⚠️ NUR AKTIVE GERÄTE DIESER EINHEIT. Ein fremdes oder stillgelegtes wirft und rollt den Check zurück.
 */
export function bucheBzAntworten(
  tx: Tx,
  a: {
    fahrzeug: Pick<typeof lagerorte.$inferSelect, "id" | "typ" | "einheitenart">;
    antworten: { bzGeraetId: string; vorhanden: boolean }[];
    quelle: NeuerMangel["quelle"];
    checkId: string;
  },
): { ergebnis: CheckBzRoh[]; fehlen: number; gemeldet: number } {
  const hier = new Map(
    tx.select({ id: bzGeraete.id, name: bzGeraete.name, aktiv: bzGeraete.aktiv }).from(bzGeraete)
      .where(eq(bzGeraete.lagerortId, a.fahrzeug.id)).all()
      .filter((g) => g.aktiv).map((g) => [g.id, g.name]),
  );
  const gesehen = new Set<string>();
  let fehlen = 0;
  let gemeldet = 0;
  const ergebnis = a.antworten.map((e): CheckBzRoh => {
    if (!hier.has(e.bzGeraetId)) throw new Error("BZ-Gerät gehört nicht zu diesem Fahrzeug");
    if (gesehen.has(e.bzGeraetId)) throw new Error("BZ-Gerät wurde doppelt geprüft");
    gesehen.add(e.bzGeraetId);
    if (!e.vorhanden) {
      fehlen++;
      const beschreibung = `${hier.get(e.bzGeraetId)} fehlt`;
      const offen = tx.select({ id: maengel.id }).from(maengel)
        .where(and(eq(maengel.lagerortId, a.fahrzeug.id), eq(maengel.beschreibung, beschreibung),
          isNull(maengel.erledigtAt)))
        .get();
      if (!offen) {
        legeMangelAn(tx, {
          lagerortId: a.fahrzeug.id,
          punkte: [punktFuerGeraet(ortsartAus(a.fahrzeug), true)],
          beschreibung,
          melderName: null,
          quelle: a.quelle,
          fotos: 0,
          jetzt: new Date(),
          checkId: a.checkId,
        });
      }
      gemeldet++;
    }
    return { bzGeraetId: e.bzGeraetId, vorhanden: e.vorhanden };
  });
  return { ergebnis, fehlen, gemeldet };
}

/** Eine Flasche aus dem Check. `getauscht`/`verfall` seit IDA-448, beide optional (Entwürfe von vorher). */
export type FlascheAntwort = {
  flascheId: string;
  druckBar: number;
  /** Gegen eine volle Reserveflasche aus dem Handlager getauscht; der Druck ist der der neuen. */
  getauscht?: boolean;
  /** Vom Etikett („YYYY-MM“): beim Tausch der neuen Flasche, sonst nur, solange keins erfasst ist. */
  verfall?: string | null;
};

/**
 * Sauerstoff: je Flasche eine Messung in `o2Messungen` (Kommentar
 * `<CHECK_MESSUNG> <referenz>`) und der Snapshot fürs Ergebnis-JSON.
 *
 * IDA-448 — DER VERFALL VOM ETIKETT. Eine Flasche ist ein fester Platz; ihr Datum gehört zu der
 * Flasche, die gerade dort steht. Geschrieben wird es nur in zwei Fällen: beim TAUSCH (dann Pflicht,
 * die neue Flasche hat ein neues Etikett) und solange KEINS erfasst ist. Ein mitgesendetes Datum zu
 * einer Flasche, die schon eins hat und nicht getauscht wurde, wird verworfen — die Oberfläche fragt
 * dann gar nicht, und ein alter Entwurf soll kein richtiges Datum überschreiben.
 *
 * Bleibt eine ABGELAUFENE Flasche an Bord, wird das ein MANGEL an der Einheit, wie ein fehlendes
 * Gerät (IDA-377): unter Mängel und im Sofort-Push. Steht derselbe Satz dort schon offen, kommt kein
 * zweiter dazu.
 */
export function bucheFlaschenMessungen(
  tx: Tx,
  a: {
    fahrzeug: Pick<typeof lagerorte.$inferSelect, "id">;
    flaschen: FlascheAntwort[];
    quelle: NeuerMangel["quelle"];
    referenz: string;
    checkId: string;
    jetzt?: Date;
  },
): {
  ergebnis: CheckFlascheRoh[]; auffaellig: number; nichtBewertbar: number;
  /** IDA-448: abgelaufen an Bord geblieben (und gemeldet). */
  abgelaufen: number;
  /** IDA-448: getauscht. */
  getauscht: number;
} {
  const jetzt = a.jetzt ?? new Date();
  let auffaellig = 0;
  let nichtBewertbar = 0;
  let abgelaufen = 0;
  let getauscht = 0;
  const flaschenHier = new Map(
    tx.select().from(o2Flaschen).where(eq(o2Flaschen.lagerortId, a.fahrzeug.id)).all()
      .map((f) => [f.id, f]),
  );
  const gesehen = new Set<string>();
  const ergebnis = a.flaschen.map((e): CheckFlascheRoh => {
    const f = flaschenHier.get(e.flascheId);
    if (!f) throw new Error("Flasche gehört nicht zu diesem Fahrzeug");   // WURF 3
    // Derselbe Riegelfall wie bei den Positionen: doppelt gesendet hieße zwei Tausche einer Flasche.
    if (gesehen.has(f.id)) throw new Error("Flasche wurde doppelt gesendet");
    gesehen.add(f.id);
    if (e.getauscht && !e.verfall) throw new Error("Getauschte Flasche ohne Verfall");
    tx.insert(o2Messungen).values({
      id: newId(), flascheId: e.flascheId, ts: jetzt, druckBar: e.druckBar,
      ...a.quelle, kommentar: `${CHECK_MESSUNG} ${a.referenz}`,
    }).run();

    // §5.12, §7.9.4: eine Flasche OHNE bekannten Nennfuelldruck ist NICHT
    // BEWERTBAR, nicht „niedrig". `fuellstandProzent` gibt bei
    // `nennfuelldruckBar <= 0` eine 0 zurueck (in `o2.ts`), und `o2Status` macht
    // daraus ampel "rot" mit `niedrig: true` — die Flasche erschiene als
    // niedrig, obwohl sie schlicht nicht bewertbar ist, UND DIE HELFERIN
    // LIEFE LOS, UM EINE VOLLE FLASCHE ZU TAUSCHEN.
    //
    // Die MESSUNG wird trotzdem geschrieben: sie ist Rohdatum und bleibt
    // richtig, auch wenn die Bewertung fehlt.
    if (f.nennfuelldruckBar <= 0) nichtBewertbar++;
    // Der Grenzwert kommt aus DIESER Flasche (DRK-308) — `flaschenHier` ist
    // die Stammzeile, nicht der Snapshot. Fehlte er hier, zaehlte der Check
    // gegen die Vorbelegung, waehrend die Uebersicht daneben gegen die
    // eingestellte Vorgabe zaehlt: zwei Zahlen fuer dieselbe Frage.
    else if (o2Status(e.druckBar, f.nennfuelldruckBar, f.wechselAbProzent).niedrig) {
      auffaellig++;
    }

    // IDA-448: Tausch oder Ersterfassung schreiben das Datum, sonst bleibt es.
    const neuesDatum = e.getauscht ? e.verfall! : f.verfall === null && e.verfall ? e.verfall : null;
    if (neuesDatum !== null && neuesDatum !== f.verfall) {
      tx.update(o2Flaschen).set({ verfall: neuesDatum }).where(eq(o2Flaschen.id, f.id)).run();
    }
    if (e.getauscht) getauscht++;
    const verfall = neuesDatum ?? f.verfall;
    const istAb = verfall !== null && istAbgelaufen(verfall, jetzt);
    if (istAb) {
      abgelaufen++;
      const beschreibung = `${f.name}: Verfall ${fmtVerfallLang(verfall)}, nicht getauscht`;
      const offen = tx.select({ id: maengel.id }).from(maengel)
        .where(and(eq(maengel.lagerortId, a.fahrzeug.id), eq(maengel.beschreibung, beschreibung),
          isNull(maengel.erledigtAt)))
        .get();
      if (!offen) {
        legeMangelAn(tx, {
          lagerortId: a.fahrzeug.id,
          punkte: [PUNKT_O2_ABGELAUFEN],
          beschreibung,
          melderName: null,
          quelle: a.quelle,
          fotos: 0,
          jetzt,
          checkId: a.checkId,
        });
      }
    }

    // Nennfuelldruck als Snapshot mitschreiben, damit der Fuellstand spaeter
    // auch dann rekonstruierbar ist, wenn die Flasche umkonfiguriert oder
    // geloescht wird.
    //
    // ⚠️ `<= 0` WIRD ALS `null` GESCHRIEBEN, NICHT ALS 0. `CheckFlascheRoh`
    // (`_lib/checkErgebnis.ts`) fuehrt DREI verschiedene Zustaende: eine
    // Zahl = Snapshot, `undefined` = Snapshot fehlt (jeder Altcheck), `null` =
    // ausdruecklich „unbekannt" — und diese Funktion ist der Schreiber, den der
    // Kommentar dort mit „ab jetzt geschrieben" meint.
    //
    // Eine geschriebene `0` ist dagegen eine ZAHL und passiert jeden
    // `??`-Riegel des Lesers ungebremst (`_lib/lesepfade/checks.ts` prueft
    // `nenn === null`); `o2Status(druck, 0)` liefert 0 %, ampel „rot" und
    // `niedrig: true`. Der historische Nachweis behauptete dann eine NIEDRIGE
    // Flasche, wo bloss die Bezugsgroesse fehlt — dieselbe Falle, die
    // `nichtBewertbar` darueber im Live-Zweig abfaengt.
    return {
      flascheId: e.flascheId,
      druckBar: e.druckBar,
      nennfuelldruckBar: f.nennfuelldruckBar > 0 ? f.nennfuelldruckBar : null,
      ...(verfall !== null ? { verfall } : {}),
      ...(e.getauscht ? { getauscht: true as const } : {}),
      ...(istAb ? { abgelaufen: true as const } : {}),
    };
  });
  return { ergebnis, auffaellig, nichtBewertbar, abgelaufen, getauscht };
}

/**
 * Plomben SETZEN (Vollcheck, Verwaltungscheck): nur aktive Plomben der Einheit.
 * Eine leere Nummer heißt „nicht neu gesetzt" — die Plombe bleibt, wie sie war.
 * Das ABLESEN im Kurzcheck bleibt in `checkAbschluss`.
 */
export function setzePlombenNummern(
  tx: Tx,
  a: { lagerortId: string; eintraege: { plombeId: string; nummer: string | null }[] },
): CheckPlombeRoh[] {
  const plombenHier = new Map(
    tx.select().from(plomben).where(eq(plomben.lagerortId, a.lagerortId)).all()
      .filter((p) => p.aktiv)
      .map((p) => [p.id, p]),
  );
  const ergebnis: CheckPlombeRoh[] = [];
  for (const e of a.eintraege) {
    const pl = plombenHier.get(e.plombeId);
    if (!pl) throw new Error("Plombe gehört nicht zu diesem Fahrzeug");
    if (!e.nummer) continue;
    tx.update(plomben).set({ nummer: e.nummer, gesetztAt: new Date() })
      .where(eq(plomben.id, pl.id)).run();
    ergebnis.push({ plombeId: pl.id, bezeichnung: pl.bezeichnung, gesetzt: e.nummer });
  }
  return ergebnis;
}

/**
 * Die `checks`-Zeile. Das Ergebnis-Objekt baut der Aufrufer.
 *
 * ⚠️ DIE FELDNAMEN IM ERGEBNIS SIND NICHT UMBENENNBAR (§4.10, 1:1-Pflicht 2) —
 * sonst wird jede historische Auswertung stumm 0 (`parseCheckErgebnis`).
 */
export function schreibeCheckZeile(
  tx: Tx,
  a: { id: string; fahrzeugId: string; quelle: Quelle; ergebnis: object },
): void {
  tx.insert(checks).values({
    id: a.id, fahrzeugId: a.fahrzeugId, ...a.quelle,
    startedAt: new Date(), completedAt: new Date(),
    ergebnis: JSON.stringify(a.ergebnis),
  }).run();
}
