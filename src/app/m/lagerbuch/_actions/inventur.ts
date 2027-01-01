"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { buchungen, chargen, inventuren, inventurPositionen, newId } from "../_db/schema";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { bestandProOrte } from "../_lib/domain/bestand";
import type { Lagerbereich } from "../_lib/domain/orte";
import { KATEGORIE_MAX_LAENGE, KATEGORIEN_AUSWAHL_MAX } from "../_lib/kategorie";
import {
  CHARGE_INVENTUR, HANDLAGER_ID, LAGER_IDS, MONAT_REGEX, PSEUDO_VERFALL, type LagerId,
} from "../_lib/konstanten";
import { lagerAus } from "../_lib/lesepfade/lager";
import { INVENTUR_TEXTE } from "../_lib/inventurTexte";
import { zaehlOrtLabel } from "../_lib/inventurOrt";
import { uebernahme } from "../_lib/inventurUebernahme";
import {
  restJeChargeFuerArtikelAnOrt, restJeChargeFuerArtikelImBereich, restJeChargeUndOrt,
} from "../_lib/lesepfade/bestand";
import { ortStamm, zaehlBereich, type OrtStammZeile } from "../_lib/lesepfade/orte";
import {
  fefoAbbuchungAnOrt, fefoAbbuchungImBereich, type Quelle, type Tx,
} from "../_lib/schreibpfade/abbuchung";
import { umlagerungVonOrt } from "../_lib/schreibpfade/umlagerung";
import { INVENTUR_PRAEFIX } from "../_lib/vorgang";
import { revalidiereBestand } from "../_lib/revalidierung";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { pruefFehler } from "@/core/formular/fehler";

/**
 * Die Nutzlast, die das Formular sendet. Unterschieden wird AN DER FORM (`ist`
 * gegen `chargen`), nicht an einem `art`-Feld — die Artikelposition bleibt damit
 * woertlich `{ artikelId, ist }` (Spec §B „Nutzlast").
 */
export type InventurNutzlast = {
  kommentar: string;
  /**
   * DRK-337 — der GEZAEHLTE ORT. `null` oder fehlend heisst „ganzer Handlager"
   * (Verhalten vor DRK-337), `HANDLAGER_ID` heisst „nur die Wurzel, also noch
   * keinem Schrank zugeordnet", sonst ein Schrank.
   */
  ortId?: string | null;
  /** IDA-453 — das gezaehlte Lager; fehlt es, der Handlager (Verhalten vor IDA-453). */
  lagerId?: LagerId;
  /** LABELS, nicht Schluessel — beschreibend fuer den Verlauf. */
  umfang?: { kategorien: string[]; faecher: string[] } | null;
  /**
   * IDA-379 — wie weit die Zaehlung IM UMFANG kam: erfasste Artikel und alle
   * Artikel, die er auf dem Schirm umfasste („x von y erfasst"). Fehlt bei
   * offenen alten Seiten; der Lauf bleibt dann ohne Angabe.
   */
  abdeckung?: { erfasst: number; gesamt: number } | null;
  positionen: Array<
    | { artikelId: string; ist: number }
    | {
        artikelId: string;
        /**
         * IDA-276 — `ausbuchen` gilt nur bei einer Zaehlung VOR EINEM SCHRANK
         * und nur fuer eine Charge, die auch auf „Nicht zugeordnet" liegt: der
         * Rest dort geht dann als Differenz ab (`_lib/inventurUebernahme.ts`).
         */
        chargen: { chargeId: string; ist: number; ausbuchen?: boolean }[];
        neu: { verfall: string; chargenNr?: string; ist: number }[];
      }
  >;
};

// Echter Ueberbestand muss zaehlbar bleiben. Eine enge Obergrenze wuerde
// vorhandene Teile am Eingang abweisen und den Abgleich unbrauchbar machen.
const IST = z.coerce.number().int("Die gezählte Menge muss eine ganze Zahl sein.").min(0, "Die gezählte Menge darf nicht unter 0 liegen.").max(99_999, "Die gezählte Menge darf höchstens 99.999 sein.");

/** Leer oder nur Leerzeichen → `CHARGE_INVENTUR`: der Herkunftshinweis bleibt. */
function chargenNrAus(roh: string | undefined): string {
  return roh?.trim() || CHARGE_INVENTUR;
}

const ArtikelPosition = z.object({ artikelId: z.string().min(1), ist: IST }).strict();

const ChargenPosition = z.object({
  artikelId: z.string().min(1),
  // NUR ANGEFASSTE Chargen. Eine hier fehlende Charge wird nicht gebucht —
  // nie implizit 0 (1:1-Pflicht 21, Spec §B).
  chargen: z.array(z.object({
    chargeId: z.string().min(1), ist: IST, ausbuchen: z.boolean().optional(),
  }).strict()),
  neu: z.array(z.object({
    verfall: z.string().regex(MONAT_REGEX, "Der Verfall muss ein Monat sein, zum Beispiel 03/2027."),
    // Keine eigene Laengengrenze: `bucheZugang` (Wareneingang) hat auch keine.
    chargenNr: z.string().optional(),
    ist: z.coerce.number().int().min(1, "Die Menge muss mindestens 1 sein.").max(99_999),
  }).strict()),
}).strict()
  .refine((p) => p.chargen.length + p.neu.length > 0, { message: "Zu einem Artikel ist keine Charge gezählt.", path: ["chargen"] })
  .refine((p) => new Set(p.chargen.map((c) => c.chargeId)).size === p.chargen.length,
    { message: "Eine Charge ist doppelt gezählt.", path: ["chargen"] })
  .refine((p) => new Set(p.neu.map((n) => `${chargenNrAus(n.chargenNr)}|${n.verfall}`)).size === p.neu.length,
    { message: "Eine Charge ist doppelt ergänzt.", path: ["neu"] });

const InventurSchema = z.object({
  kommentar: z.string().trim().min(1, "Der Kommentar fehlt."),
  /*
   * DRK-337 — NICHT beschreibend, sondern WIRKSAM: der Ort entscheidet, gegen
   * welchen Bestand gerechnet und auf welchen Ort korrigiert wird. Ob es ihn
   * gibt, prueft `zaehlBereich` in der Transaktion — nur dort ist die Liste der
   * Orte bekannt, und nur dort ist sie zum Zeitpunkt des Schreibens aktuell.
   */
  ortId: z.string().min(1).nullable().optional(),
  lagerId: z.enum(LAGER_IDS).optional(),
  // BESCHREIBEND: der Filter beim Abschluss, als LABELS fuer den Verlauf.
  umfang: z.object({
    kategorien: z.array(z.string().max(KATEGORIE_MAX_LAENGE)).max(KATEGORIEN_AUSWAHL_MAX),
    faecher: z.array(z.string().max(200)).max(500),
  }).strict().nullable().optional(),
  positionen: z.array(z.union([ArtikelPosition, ChargenPosition]))
    .min(1, "Es ist noch nichts gezählt.")
    .refine((ps) => new Set(ps.map((p) => p.artikelId)).size === ps.length,
      { message: "Ein Artikel ist doppelt gezählt." }),
  /*
   * IDA-379 — BESCHREIBEND wie `umfang`: der Server kennt den Spaltenfilter
   * nicht und kann die Gesamtzahl nicht selbst bilden. Geprueft wird, was er
   * pruefen kann — erfasst ist hoechstens gesamt und hoechstens die Zahl der
   * gesendeten Artikel (ausgeblendete gezaehlte Artikel stehen nur dort).
   */
  abdeckung: z.object({
    erfasst: z.number().int().min(0),
    gesamt: z.number().int().min(0).max(1_000_000),
  }).strict().refine((a) => a.erfasst <= a.gesamt, { message: "Es sind mehr Artikel gezählt als vorhanden." })
    .nullable().optional(),
  /*
   * IDA-358: die Sendungs-ID des Geraets (`core/entwurf`), die ID des Laufs —
   * eine Wiederholung nach verlorener Antwort findet ihn vor und bucht die
   * Korrekturen nicht ein zweites Mal. Optional fuer offene alte Seiten.
   */
  sendungId: z.string().uuid().optional(),
}).refine((v) => !v.abdeckung || v.abdeckung.erfasst <= v.positionen.length,
  { message: "Es sind mehr Artikel erfasst als gezählt.", path: ["abdeckung"] });

type ArtikelPositionT = z.infer<typeof ArtikelPosition>;
type ChargenPositionT = z.infer<typeof ChargenPosition>;
type Lauf = {
  inventurId: string; referenz: string; quelle: Quelle; kommentar: string;
  /**
   * DRK-337 — WOHIN EIN UEBERHANG GEHT, DER NIRGENDS SCHON LIEGT. Beim ganzen
   * Handlager ist das die Wurzel („noch nicht einsortiert", Betreiberentscheidung
   * DRK-297); bei einer Zaehlung VOR EINEM SCHRANK ist es dieser Schrank — sonst
   * fiele Material, das jemand gerade dort in der Hand hatte, auf einen Ort, an
   * dem es nicht liegt (Akzeptanzkriterium 3).
   */
  rueckfallOrt: string;
  /** IDA-453 — die Wurzel des gezaehlten Lagers: „ohne Schrank" fuer Uebernahme und Ausbuchen. */
  wurzel: LagerId;
  /**
   * IDA-276 — WOHIN EINE UEBERNAHME AUS „NICHT ZUGEORDNET" GEHT: der gezaehlte
   * Schrank. `null`, wenn die Wurzel selbst zum gezaehlten Bereich gehoert
   * (ganzer Handlager oder „Nicht zugeordnet") — dann gibt es nichts zu
   * uebernehmen, die Ware liegt ja schon im Bereich.
   */
  uebernahmeZiel: string | null;
};

/** Fachliche Abweisung INNERHALB der Transaktion — sie rollt alles zurueck. */
class InventurAbgewiesen extends Error {}

function positionSpeichern(
  tx: Tx, lauf: Lauf, artikelId: string, chargeId: string | null, erwartet: number, gezaehlt: number,
): void {
  tx.insert(inventurPositionen).values({
    id: newId(), inventurId: lauf.inventurId, artikelId, chargeId, erwartet, gezaehlt,
  }).run();
}

/**
 * Der ARTIKELWEG — unveraendert gegenueber vor DRK-299, plus die gespeicherte
 * Position. Liefert, ob die Position abwich.
 *
 * `orte`/`stamm` kommen FERTIG BERECHNET vom Aufrufer (`inventurKorrektur`) —
 * beide haengen an keiner Charge und keinem Artikel, ein Neuladen je Position
 * waere unnoetig (Fixrunde 1, Befund 3: `better-sqlite3` ist synchron, eine
 * Inventur mit vielen Positionen blockierte sonst laenger als noetig die
 * gesamte Suite, nicht nur dieses Modul).
 */
function artikelPosition(
  tx: Tx, lauf: Lauf, bereich: Lagerbereich, stamm: Map<string, OrtStammZeile>,
  position: ArtikelPositionT,
): boolean {
  // Der Bestand wird innerhalb derselben Transaktion frisch gelesen. Das
  // Lagerortfeld bleibt erhalten, damit Fahrzeugbestand nicht einfliesst.
  const zeilen = tx.select({ lagerortId: buchungen.lagerortId, menge: buchungen.menge })
    .from(buchungen).where(eq(buchungen.artikelId, position.artikelId)).all();
  const liveBestand = bestandProOrte(zeilen, bereich);
  const diff = position.ist - liveBestand;
  positionSpeichern(tx, lauf, position.artikelId, null, liveBestand, position.ist);
  if (diff === 0) return false;

  if (diff < 0) {
    // DRK-297 (Nachtrag) — der Bereich, nicht die Wurzel: liegt der Bestand in
    // einem Schrank, fand die Wurzel dort nichts und kappte nach I2 auf zu
    // wenig, ohne den Fehlschlag zu melden.
    fefoAbbuchungImBereich(tx, {
      artikelId: position.artikelId, menge: -diff, bereich,
      quelle: lauf.quelle, kommentar: lauf.kommentar, referenz: lauf.referenz, typ: "korrektur",
    });
    return true;
  }

  // ⚠️ DIE GERATENE CHARGE (korrektur.ts:15-27) — nur im Artikelweg.
  const vorhandeneChargen = tx.select().from(chargen).where(eq(chargen.artikelId, position.artikelId)).all();
  let chargeId: string;
  if (vorhandeneChargen.length > 0) {
    chargeId = juengsteZuerst(vorhandeneChargen)[0]!.id;
  } else {
    chargeId = newId();
    tx.insert(chargen).values({
      id: chargeId, artikelId: position.artikelId, chargenNr: CHARGE_INVENTUR,
      verfall: PSEUDO_VERFALL, createdAt: new Date(),
    }).run();
  }
  const bestandJeOrt = restJeChargeUndOrt(tx, position.artikelId).get(chargeId);
  bucheKorrektur(tx, lauf, bereich, stamm, position.artikelId, chargeId, diff, bestandJeOrt);
  return true;
}

/**
 * Der CHARGENWEG (DRK-299). Liefert die Zahl abweichender Positionen.
 * Keine geratene Charge, kein FEFO: gebucht wird auf GENAU die gezaehlte Charge.
 */
function chargenPosition(
  tx: Tx, lauf: Lauf, bereich: Lagerbereich, stamm: Map<string, OrtStammZeile>,
  position: ChargenPositionT,
): number {
  // Vor dem Anlegen neuer Chargen gelesen — eine neue Charge hat Rest 0.
  const rest = restJeChargeFuerArtikelImBereich(tx, position.artikelId, bereich);
  // DRK-297, Fixrunde 1 (Befund 3) — EINMAL je Position geladen, nicht einmal
  // je gezaehlter Charge: `restJeChargeUndOrt` aggregiert die GESAMTE
  // Buchungshistorie des Artikels ohne Ortspraedikat und ist damit die
  // teuerste Abfrage in dieser Funktion.
  const bestandJeCharge = restJeChargeUndOrt(tx, position.artikelId);
  // IDA-276 — der Rest je Charge auf der Wurzel, LIVE in derselben Transaktion
  // gelesen wie alles andere. Nur vor einem Schrank: sonst gehoert die Wurzel
  // zum gezaehlten Bereich und steht schon in `rest`.
  const ungeordnet = lauf.uebernahmeZiel === null
    ? new Map<string, number>()
    : restJeChargeFuerArtikelAnOrt(tx, position.artikelId, lauf.wurzel);
  const zuZaehlen: { chargeId: string; ist: number; ausbuchen?: boolean }[] = [];

  for (const c of position.chargen) {
    const zeile = tx.select().from(chargen).where(eq(chargen.id, c.chargeId)).get();
    if (!zeile || zeile.artikelId !== position.artikelId) {
      throw new InventurAbgewiesen(INVENTUR_TEXTE.chargeUnpassend);
    }
    zuZaehlen.push(c);
  }

  for (const n of position.neu) {
    const chargenNr = chargenNrAus(n.chargenNr);
    const treffer = juengsteZuerst(tx.select().from(chargen).where(and(
      eq(chargen.artikelId, position.artikelId),
      eq(chargen.chargenNr, chargenNr),
      eq(chargen.verfall, n.verfall),
    )).all())[0];
    let chargeId = treffer?.id;
    if (!chargeId) {
      chargeId = newId();
      // ECHTES MHD, kein PSEUDO_VERFALL — die Charge ist gezaehlt, nicht geraten.
      tx.insert(chargen).values({
        id: chargeId, artikelId: position.artikelId, chargenNr, verfall: n.verfall, createdAt: new Date(),
      }).run();
    }
    if (zuZaehlen.some((z) => z.chargeId === chargeId)) {
      throw new InventurAbgewiesen(INVENTUR_TEXTE.chargeDoppelt);
    }
    zuZaehlen.push({ chargeId, ist: n.ist });
  }

  let abweichend = 0;
  for (const z of zuZaehlen) {
    const hier = rest.get(z.chargeId) ?? 0;
    /*
     * IDA-276 — die Rechnung steht einmal, in `uebernahme`; die Insel zeigt
     * mit derselben Funktion, was hier gebucht wird. Ohne Wurzelbestand (oder
     * ohne Schrank) ist sie woertlich der alte Weg: `umlagern` und `ausbuchen`
     * sind 0, `erwartet` ist der Rest im Bereich.
     */
    const u = uebernahme(hier, ungeordnet.get(z.chargeId) ?? 0, z.ist, z.ausbuchen ?? false);
    positionSpeichern(tx, lauf, position.artikelId, z.chargeId, u.erwartet, z.ist);
    if (u.umlagern > 0 && lauf.uebernahmeZiel !== null) {
      umlagerungVonOrt(tx, {
        artikelId: position.artikelId, chargeId: z.chargeId, menge: u.umlagern,
        vonOrt: lauf.wurzel, nachLagerortId: lauf.uebernahmeZiel,
        quelle: lauf.quelle, kommentar: lauf.kommentar, referenz: lauf.referenz,
      });
    }
    if (u.ausbuchen > 0) {
      fefoAbbuchungAnOrt(tx, {
        artikelId: position.artikelId, chargeId: z.chargeId, menge: u.ausbuchen, ort: lauf.wurzel,
        quelle: lauf.quelle, kommentar: lauf.kommentar, referenz: lauf.referenz, typ: "korrektur",
      });
    }
    // Was nach der Umlagerung im Schrank noch fehlt oder uebersteht.
    const diff = z.ist - hier - u.umlagern;
    // Kein Kappen noetig: `ist >= 0`, der Rest dieser Charge danach ist `ist` (I2).
    if (diff !== 0) {
      bucheKorrektur(
        tx, lauf, bereich, stamm, position.artikelId, z.chargeId, diff, bestandJeCharge.get(z.chargeId),
      );
    }
    if (u.abweichung !== 0) abweichend++;
  }
  return abweichend;
}

/** `verfall` ↓, `createdAt` ↓, `id` ↓ — derselbe Tiebreak wie `korrektur.ts`. */
function juengsteZuerst<T extends { id: string; verfall: string; createdAt: Date }>(zeilen: T[]): T[] {
  return zeilen.slice().sort((a, b) =>
    b.verfall.localeCompare(a.verfall)
    || b.createdAt.getTime() - a.createdAt.getTime()
    || b.id.localeCompare(a.id));
}

/**
 * DRK-297 (Nachtrag) — schreibt NICHT MEHR BLIND auf die Wurzel.
 *
 *   diff < 0  → ueber `fefoAbbuchung`, `chargeId`-gescoped, `orte`: die Menge
 *               verschwindet dort, wo sie liegt, und die I2-Kappung greift.
 *               `chargeId` haelt die FEFO-Verteilung auf GENAU diese eine
 *               Charge fest — sonst koennte eine ANDERE, frueher ablaufende
 *               Charge desselben Artikels die Korrektur abbekommen, und das
 *               Journal wiche von der gespeicherten Position (die genau
 *               diese `chargeId` traegt) ab.
 *   diff > 0  → Gutschrift an den Ort, an dem die Charge SCHON Bestand hat:
 *               unter den Orten mit Bestand > 0 der mit der kleinsten
 *               `ortSortierung` (Gleichstand: kleinere `lagerortId`) — DIESELBE
 *               Ordnung, die FEFOs Raenge 4/5 verwenden (`domain/fefo.ts`).
 *               Hat die Charge NIRGENDS Bestand, traegt `lauf.rueckfallOrt`:
 *               beim ganzen Handlager die Wurzel — „noch nicht einsortiert"
 *               (Betreiberentscheidung des Hauptlaufs) —, bei einer Zaehlung
 *               vor einem Schrank DIESER Schrank (DRK-337). ⚠️ Der Rueckfall
 *               ist bei einer Ortszaehlung der REGELFALL, nicht die Ausnahme:
 *               `orte` ist dann einelementig, und was dort noch nicht liegt,
 *               hat auch keinen Kandidaten. Bliebe hier die Wurzel stehen,
 *               buchte jede Ortszaehlung ihren Ueberhang an den Ort, vor dem
 *               gerade NIEMAND stand.
 *
 * ⚠️ FIXRUNDE 1, BEFUND 1 — `orte` (= `handlagerOrte(tx)`) liefert BAUMORDNUNG
 * und stellt die Wurzel unbedingt voran (`domain/orte.ts`: `ergebnis.push(id)`
 * VOR dem Abstieg in die Kinder), unabhaengig von deren `sortierung`. FEFOs
 * Raenge 4/5 kennen dieses Wurzelprivileg NICHT. Heute deckungsgleich, weil
 * die Migration der Wurzel `sortierung` 0 gibt und jeder Schrank einen
 * positiven Wert — ein Schrank mit `sortierung <= 0` triebe beide Ordnungen
 * auseinander, und ein negativer wie ein positiver Diff derselben Inventur
 * waehlten dann VERSCHIEDENE Orte. Deshalb wird hier extra sortiert, statt
 * `orte.find(...)` (Baumordnung) zu verwenden.
 *
 * Vorher schrieb diese Funktion die Rohmenge direkt auf `lagerortId:
 * HANDLAGER_ID`, ohne FEFO und ohne I2-Kappung: eine Charge, die vollstaendig
 * in einem Schrank liegt, konnte den (Wurzel, Charge)-Saldo ins Minus druecken
 * — in ein Journal, das kein UPDATE und kein DELETE kennt.
 */
function bucheKorrektur(
  tx: Tx, lauf: Lauf, bereich: Lagerbereich, stamm: Map<string, OrtStammZeile>,
  artikelId: string, chargeId: string, diff: number, bestandJeOrt: Map<string, number> | undefined,
): void {
  if (diff < 0) {
    fefoAbbuchungImBereich(tx, {
      artikelId, chargeId, menge: -diff, bereich,
      quelle: lauf.quelle, kommentar: lauf.kommentar, referenz: lauf.referenz, typ: "korrektur",
    });
    return;
  }

  const bestand = bestandJeOrt ?? new Map<string, number>();
  const kandidaten = bereich.filter((ort) => (bestand.get(ort) ?? 0) > 0);
  kandidaten.sort((a, b) =>
    (stamm.get(a)?.sortierung ?? 0) - (stamm.get(b)?.sortierung ?? 0) || a.localeCompare(b));
  const ziel = kandidaten[0] ?? lauf.rueckfallOrt;
  tx.insert(buchungen).values({
    id: newId(), ts: new Date(), typ: "korrektur", artikelId, chargeId, lagerortId: ziel, menge: diff,
    quelleTyp: lauf.quelle.quelleTyp, quelleId: lauf.quelle.quelleId,
    referenz: lauf.referenz, kommentar: lauf.kommentar,
  }).run();
}

/**
 * DRK-337 — der Umfang als eine Zeichenkette fuer den append-only Verlauf.
 *
 * ⚠️ DER ORTSNAME KOMMT AUS DER DATENBANK, NICHT AUS DER NUTZLAST. Kategorien
 * und Faecher sind Labels, die das Formular schickt — dort sind sie auch der
 * Wert selbst. Beim Ort schickt das Formular eine KENNUNG; der Name daneben
 * waere eine zweite, ungepruefte Behauptung ueber denselben Ort, und im
 * Verlauf stuende sie unkorrigierbar (append-only).
 *
 * `null` heisst weiterhin „kein Filter, ganzer Handlager": ein Lauf ueber den
 * ganzen Handlager ohne Spaltenfilter sieht im Verlauf aus wie vor DRK-337.
 */
function umfangJson(
  filter: { kategorien: string[]; faecher: string[] } | null,
  ortId: string | null,
  ortLabel: string,
  // IDA-453 — ein Lauf ueber ein ganzes anderes Lager nennt das Lager, sonst laese er sich als
  // „ganzer Handlager".
  mitOrt: boolean,
): string | null {
  if (!filter && !mitOrt) return null;
  return JSON.stringify({
    kategorien: filter?.kategorien ?? [],
    faecher: filter?.faecher ?? [],
    // ⚠️ OHNE ORTSWAHL FEHLEN BEIDE FELDER GANZ, statt `null` zu tragen: ein Lauf
    // ueber den ganzen Handlager schreibt damit BUCHSTABENGLEICH dieselbe
    // Zeichenkette wie vor DRK-337. `umfangAus` liest ein fehlendes Feld
    // ohnehin als `null` — Altlaeufe und neue Laeufe bleiben eine Sorte.
    //
    // ⚠️ DIE KENNUNG STEHT NEBEN DEM NAMEN, UND ZWAR WEIL DER VERLAUF
    // APPEND-ONLY IST (dritter Codex-Befund). Solange zwei Schraenke gleich
    // heissen duerfen, ist der NAME allein keine Identitaet: zwei Laeufe an
    // verschiedenen Orten stuenden als derselbe „Ort Schrank 1" da, und
    // spaeter ist das nicht mehr aufzuloesen — hier gibt es kein UPDATE.
    // Der Name bleibt trotzdem der ANGEZEIGTE Wert: er ist das, was ein Leser
    // wiedererkennt, und er ueberlebt auch das Umbenennen des Schranks.
    ...(mitOrt ? { ort: ortLabel, ...(ortId === null ? {} : { ortId }) } : {}),
  });
}

/**
 * Gleicht ausschliesslich die tatsaechlich gezaehlten Positionen gegen den
 * LIVE-Bestand AM GEZAEHLTEN ORT ab (DRK-337: ganzer Handlager ohne Angabe,
 * sonst die Wurzel allein oder ein Schrank) und speichert den Lauf mit JEDER
 * angefassten Position (DRK-299). Lauf, Positionen und Buchungen entstehen
 * atomar; die Lauf-ID ist die ID in `inventur:<id>`.
 *
 * Dieser Pfad ist bewusst von `korrekturAufLagerort` getrennt: Inventurzugang
 * ohne vorhandene Charge braucht den Herkunftshinweis `Inventur`, waehrend der
 * allgemeine Korrekturpfad `Korrektur` anlegt.
 */
export async function inventurKorrektur(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ korrigiert: number; inventurId: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ korrigiert: number; inventurId: string }>> => {
    const geparst = InventurSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return pruefFehler(feldFehler);
    }
    const v = geparst.data;
    const ortId = v.ortId ?? null;
    const lagerId = v.lagerId ?? HANDLAGER_ID;

    /*
     * IDA-358 — DIE WIEDERHOLUNG EINES SCHON GEBUCHTEN LAUFS, vor jeder
     * Pruefung: geantwortet wird mit damals. `korrigiert` steht nicht im Lauf,
     * es folgt aber aus den Positionen — abweichend ist, was anders gezaehlt
     * als erwartet wurde (`artikelPosition`: `diff`, `chargenPosition`:
     * `u.abweichung`, beide `gezaehlt - erwartet`).
     */
    if (v.sendungId) {
      const frueher = db.select({ id: inventuren.id }).from(inventuren).where(eq(inventuren.id, v.sendungId)).get();
      if (frueher) {
        const pos = db.select({ erwartet: inventurPositionen.erwartet, gezaehlt: inventurPositionen.gezaehlt })
          .from(inventurPositionen).where(eq(inventurPositionen.inventurId, frueher.id)).all();
        return { ok: true, wert: { korrigiert: pos.filter((p) => p.gezaehlt !== p.erwartet).length, inventurId: frueher.id } };
      }
    }

    const inventurId = v.sendungId ?? newId();
    const lauf: Lauf = {
      inventurId,
      referenz: `${INVENTUR_PRAEFIX}${inventurId}`,
      quelle: { quelleTyp: "oidc", quelleId: viewer.sub },
      kommentar: v.kommentar,
      rueckfallOrt: ortId ?? lagerId,
      uebernahmeZiel: null,
      wurzel: lagerId,
    };
    let korrigiert = 0;

    try {
      db.transaction((tx) => {
        // DRK-297, Fixrunde 1 (Befund 3) — EINMAL fuer den ganzen Lauf geladen:
        // beide haengen an keiner Position, ein Neuladen je Artikel oder je
        // Charge waere unnoetig (`better-sqlite3` ist synchron, s. Kopf von
        // `lesepfade/bestand.ts`).
        //
        // ⚠️ DRK-337 — DIESE DREI ZEILEN STEHEN JETZT VOR DEM KOPF, nicht mehr
        // dahinter: der Kopf traegt den Ortsnamen, und der kommt aus `stamm`.
        // Die alte Reihenfolge („zuerst der Kopf, die Positionen tragen einen
        // Fremdschluessel auf ihn") bleibt gewahrt — Positionen entstehen erst
        // in der Schleife darunter.
        // IDA-453 — ein Lager, das es in dieser Datenbank nicht gibt, weist ab wie ein unbekannter Ort.
        const lager = lagerAus(tx, lagerId);
        const bereich = zaehlBereich(tx, ortId, lagerId);
        if (!bereich || !lager) throw new InventurAbgewiesen(INVENTUR_TEXTE.ortUnbekannt);
        const stamm = ortStamm(tx);
        if (ortId !== null && !bereich.includes(lagerId)) lauf.uebernahmeZiel = ortId;
        tx.insert(inventuren).values({
          id: inventurId, ts: new Date(), quelleTyp: lauf.quelle.quelleTyp, quelleId: lauf.quelle.quelleId,
          kommentar: v.kommentar,
          umfang: umfangJson(
            v.umfang ?? null, ortId, zaehlOrtLabel(ortId, stamm.get(ortId ?? "")?.name, lager),
            ortId !== null || lagerId !== HANDLAGER_ID,
          ),
          erfasst: v.abdeckung?.erfasst ?? null,
          gesamt: v.abdeckung?.gesamt ?? null,
        }).run();
        for (const position of v.positionen) {
          korrigiert += "ist" in position
            ? (artikelPosition(tx, lauf, bereich, stamm, position) ? 1 : 0)
            : chargenPosition(tx, lauf, bereich, stamm, position);
        }
      });
    } catch (e) {
      if (e instanceof InventurAbgewiesen) return { ok: false, fehler: e.message };
      // SQLite- und Infrastrukturtexte gehoeren weder ins Formular noch an den
      // Client. Erwartbare Eingabefehler wurden bereits oberhalb abgebildet.
      return { ok: false, fehler: INVENTUR_TEXTE.buchungsFehler };
    }

    /*
     * Die Bestandsflaechen kommen aus der modulweiten Liste (DRK-374); der
     * INVENTURVERLAUF steht daneben, weil er kein Bestand ist, sondern die
     * Historie der Laeufe — die aendert nur diese Action.
     */
    revalidiereBestand();
    revalidatePath("/m/lagerbuch/verwaltung/inventur/verlauf");
    return { ok: true, wert: { korrigiert, inventurId } };
  });
}
