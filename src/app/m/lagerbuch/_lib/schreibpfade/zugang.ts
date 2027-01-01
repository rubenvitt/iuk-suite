/**
 * DER ZUGANG — transaktionsFREI (Festlegung H3), wie `abbuchung` und
 * `umlagerung` daneben. Kein "use client", kein Icon-Import.
 *
 * ⚠️ WARUM ES DIESE DATEI SEIT DRK-313 GIBT: den Zugang buchen jetzt ZWEI
 * Flaechen — der Artikel-Drawer der Verwaltung (`bucheZugang`) und die
 * Auffuellansicht der GF (`bucheAuffuellung`). Vorher stand der Vorgang
 * ausgeschrieben in `_actions/buchung.ts`, und das war richtig, solange es
 * einen Aufrufer gab. Bei zwei Aufrufern haengen vier Invarianten daran, und
 * jede einzelne faellt STILL aus, wenn die zweite Fassung sie vergisst:
 *
 *  1. **I5 — die Charge gehoert zu diesem Artikel.** Ohne die Pruefung steigt
 *     der Bestand des FALSCHEN Artikels, und FEFO findet die Charge nie wieder
 *     („phantom, un-withdrawable Bestand"). Das Journal ist append-only.
 *  2. **Das Ziel liegt im HANDLAGER-BEREICH und ist AKTIV.** Ohne sie
 *     entschiede der Fremdschluessel — und der laesst ein FAHRZEUG klaglos
 *     durch, weil es eine gueltige `lagerorte.id` ist. Aus einem Wareneingang
 *     wuerde still eine Fahrzeugbuchung.
 *  3. **Ein Zugang loescht die Bestellt-Markierung** (§5.5). Eine Markierung,
 *     die die Lieferung ueberlebt, fuehrt die Position dauerhaft als
 *     „bestellt" — und die Bestelliste schlaegt sie nie wieder vor.
 *  4. **Der Artikel ist AKTIV** (DRK-380). Ein deaktivierter Artikel steht in
 *     keiner Bedienliste mehr — Entnahme, Auffuellen, Dashboard und Vorlagen
 *     lassen ihn weg. Material, das trotzdem auf ihn zugeht, ist danach
 *     praktisch unsichtbar: es taucht nur noch in der Verwaltungsliste und im
 *     Journal auf. Die Begruendung der Richtung steht an der Pruefung selbst.
 *
 * ⚠️ DIE VIER WUERFE SIND DIE LETZTE BANK, NICHT DIE ERSTE. Sie rollen die
 * Transaktion zurueck und halten auch eine manipulierte Nutzlast;
 * `bucheAuffuellung` beantwortet dieselben Lagen VORHER noch einmal mit
 * einem eigenen, laengeren Satz, weil ihre Flaeche keinen Platz fuer ein
 * Formularfeld hat.
 *
 * ⚠️ SIE SIND SEIT DRK-193 `BuchungAbgewiesen` UND NICHT `Error`, und das ist
 * die Zusage, die ihre Texte auf den Schirm traegt: `bucheZugang` hat keine
 * Vorabpruefung, ihr `catch` reicht genau diese Klasse durch und faengt alles
 * andere — ein SQLite-Text nahm vorher denselben Weg. Wer hier einen Wurf
 * ergaenzt und die Klasse vergisst, verliert den Satz still hinter dem
 * Rueckfall „Zugang konnte nicht gebucht werden."; die Begruendung steht in
 * `_lib/buchungAbgewiesen.ts`.
 *
 * ⚠️ DER WURF VON DRK-380 IST DESHALB LAENGER ALS DIE DREI AELTEREN. Der
 * Schirm, den er erreicht, ist der Artikel-Drawer — und dort sitzt der
 * Schalter „Aktiv" zwei Karten ueber dem Formular. Ein knappes „Artikel ist
 * deaktiviert" saehe an dieser Stelle aus wie ein Defekt; der Satz nennt
 * stattdessen den naechsten Griff.
 */
import { and, asc, eq } from "drizzle-orm";
import { artikel, buchungen, chargen, lagerArtikel, newId } from "../../_db/schema";
import { BuchungAbgewiesen } from "../buchungAbgewiesen";
import {
  CHARGE_OHNE_NUMMER, CHARGE_OHNE_VERFALL, HANDLAGER_ID, istOhneVerfall,
} from "../konstanten";
import { lagerVonOrt, ortStamm } from "../lesepfade/orte";
import { findeFahrzeug } from "./fahrzeug";
import type { Quelle, Tx } from "./abbuchung";

/**
 * DIE CHARGE EINES ZUGANGS — entweder eine bestehende oder eine neue.
 *
 * ⚠️ EINE UNION UND NICHT ZWEI OPTIONALE FELDER. `{ chargeId?, neueCharge? }`
 * hat vier Zustaende, von denen zwei Unsinn sind (beide gesetzt, keins
 * gesetzt); beide Actions mussten sie bisher mit einem `refine` wegschneiden.
 * Die Union hat zwei Zustaende, und der Compiler haelt sie.
 */
export type ZugangCharge =
  | { art: "vorhanden"; chargeId: string }
  | { art: "neu"; chargenNr: string; verfall: string };

/**
 * Bucht `menge` als Wareneingang an `lagerortId` und gibt die Charge zurueck,
 * auf die gebucht wurde — bei `art: "neu"` die frisch angelegte.
 */
export function zugangBuchen(
  tx: Tx,
  args: {
    artikelId: string;
    menge: number;
    /** `HANDLAGER_ID` heisst „im Handlager, Schrank noch nicht zugeordnet". */
    lagerortId: string;
    charge: ZugangCharge;
    quelle: Quelle;
    kommentar: string | null;
    referenz: string | null;
    /** IDA-358: die ID der Journalzeile, wenn eine Sendung sie vorgibt (`sendung.ts`). */
    id?: string;
  },
): { chargeId: string } {
  const { artikelId, menge, lagerortId, charge, quelle, kommentar, referenz } = args;

  const chargeId = zugangsCharge(tx, artikelId, charge);

  /*
   * DER BEREICH, NICHT DER DIREKTE ELTERNTEIL — Codex-Befund P2 zu PR #174.
   *
   * ⚠️ HIER STAND `ort.parentId !== HANDLAGER_ID`, UND DAS WAR MIT DER AUSWAHL
   * NICHT MEHR EINIG. `handlagerSchraenke` (und damit `zugangsZiele`, die die
   * Wahl fuellt) steigt ueber `teilbaum` BELIEBIG TIEF ab; ein Ort unterhalb
   * eines Schranks stand also zur Wahl und wurde hier unten trotzdem
   * abgewiesen — eine angebotene Buchung, die immer scheitert.
   *
   * ⚠️ HEUTE UNERREICHBAR, ABER NICHT HARMLOS: `createSchrank` verdrahtet
   * `parentId: HANDLAGER_ID`, tiefere Orte koennen also nur aus einem Import
   * kommen. Genau darauf ist `teilbaum` aber gebaut — `zaehlBereich`
   * (`_lib/lesepfade/orte.ts`) schreibt es aus: „Schraenke haben heute keine
   * Kinder, aber ein spaeter eingehaengter Ort fiele sonst still aus der
   * Zaehlung." Diese Pruefung war die einzige Stelle, die das anders sah.
   *
   * Die Bauform ist die von `bucheUmlagerung`, die dieselbe Frage schon so
   * stellt: Mengenlehre ueber `handlagerOrte`, kein Elternteil-Vergleich.
   */
  // IDA-450: Handlager ODER Bund-Lager — dieselbe Mengenlehre je Lager (`lagerVonOrt`).
  const lager = lagerVonOrt(tx, lagerortId);
  if (!lager) {
    throw new BuchungAbgewiesen("Ziel ist kein Ort im Handlager oder Bund-Lager");
  }
  /*
   * ⚠️ DIE WURZEL BLEIBT VON DER AKTIV-PROBE AUSGENOMMEN, wie bisher: sie ist
   * kein Schrank, den man stilllegt, sondern das „noch nicht zugeordnet" des
   * Handlagers. Waere sie einbezogen, haenge der Altbestands-Weg an einem Feld,
   * das keine Oberflaeche setzt.
   */
  if (lagerortId !== lager && !ortStamm(tx).get(lagerortId)?.aktiv) {
    throw new BuchungAbgewiesen("Ziel ist kein gültiger, aktiver Schrank im Lager");
  }

  tx.insert(buchungen)
    .values({
      id: args.id ?? newId(),
      ts: new Date(),
      typ: "zugang",
      artikelId,
      chargeId,
      lagerortId,
      menge,
      quelleTyp: quelle.quelleTyp,
      quelleId: quelle.quelleId,
      referenz,
      kommentar,
    })
    .run();

  // §5.5 — siehe Punkt 3 im Kopf dieser Datei. IDA-450: „bestellt" gilt je Lager — ein Eingang
  // ins Bund-Lager löscht dessen Markierung, nicht die des Handlagers.
  if (lager === HANDLAGER_ID) {
    tx.update(artikel).set({ bestelltAt: null }).where(eq(artikel.id, artikelId)).run();
  } else {
    tx.update(lagerArtikel).set({ bestelltAt: null })
      .where(and(eq(lagerArtikel.lagerId, lager), eq(lagerArtikel.artikelId, artikelId))).run();
  }

  return { chargeId };
}

/**
 * DRK-485 — DER WARENEINGANG DIREKT AN EINER EINHEIT (Fahrzeug oder Tasche),
 * ohne dass das Material vorher irgendwo im Buch lag.
 *
 * ⚠️ EINE EIGENE FUNKTION UND KEIN SCHALTER AN `zugangBuchen`. Punkt 2 im Kopf
 * dieser Datei („das Ziel liegt im Handlager") ist genau die Pruefung, die
 * einen Wareneingang nicht still zur Fahrzeugbuchung werden laesst — ein
 * Parameter, der sie abschaltet, waere derselbe stille Weg mit einem Namen.
 * Hier ist das Ziel stattdessen AUSDRUECKLICH eine aktive Einheit, und ein
 * Schrank wird genauso abgewiesen wie dort ein Fahrzeug.
 *
 * ⚠️ PUNKT 3 GILT HIER NICHT: die Bestellt-Markierung bleibt stehen. Die
 * Bestellliste rechnet mit dem HANDLAGER-Bestand (`bestellvorschlag`), und der
 * aendert sich durch Material an einer Einheit nicht. Loeschte dieser Weg die
 * Markierung, schluege die Liste eine laufende Bestellung ein zweites Mal vor,
 * waehrend das Handlager weiter auf sie wartet (Entscheidung zu DRK-485).
 *
 * `typ: "zugang"` wie jeder Wareneingang, `referenz: null` — der Ort steht in
 * der Journalspalte „Ort", und ein eigenes Etikett beschriebe denselben
 * Vorgang zweimal (dieselbe Abwaegung wie bei `bucheAuffuellung`).
 */
export function zugangAnEinheitBuchen(
  tx: Tx,
  args: {
    artikelId: string;
    menge: number;
    einheitId: string;
    charge: ZugangCharge;
    quelle: Quelle;
  },
): { chargeId: string } {
  const { artikelId, menge, einheitId, charge, quelle } = args;

  // Das Ziel ZUERST: eine abgewiesene Einheit soll keine Charge anlegen, auch
  // keine, die der Rueckroll gleich wieder nimmt.
  if (!findeFahrzeug(tx, einheitId)?.aktiv) {
    throw new BuchungAbgewiesen("Ziel ist kein gültiges, aktives Fahrzeug und keine aktive Tasche");
  }

  const chargeId = zugangsCharge(tx, artikelId, charge);

  tx.insert(buchungen)
    .values({
      id: newId(),
      ts: new Date(),
      typ: "zugang",
      artikelId,
      chargeId,
      lagerortId: einheitId,
      menge,
      quelleTyp: quelle.quelleTyp,
      quelleId: quelle.quelleId,
      referenz: null,
      kommentar: null,
    })
    .run();

  return { chargeId };
}

/**
 * DIE PUNKTE 1 UND 4 AUS DEM KOPF DIESER DATEI — der Artikel ist aktiv, die
 * Charge gehoert zu ihm oder entsteht neu. Gibt die Charge zurueck, auf die
 * gebucht wird.
 *
 * ⚠️ EINE FUNKTION FUER BEIDE ZUGANGSARTEN (DRK-485): der Wareneingang ins
 * Handlager (`zugangBuchen`) und der direkt an einer Einheit
 * (`zugangAnEinheitBuchen`) teilen genau diese zwei Invarianten und
 * unterscheiden sich allein im Ziel. Eine zweite Fassung vergaesse eine davon
 * still — derselbe Grund, aus dem diese Datei ueberhaupt existiert.
 */
function zugangsCharge(tx: Tx, artikelId: string, charge: ZugangCharge): string {
  /*
   * DER ARTIKEL IST AKTIV — Punkt 4 im Kopf dieser Datei, DRK-380.
   *
   * ⚠️ SIE STEHT GANZ VORN, VOR DEM ANLEGEN EINER NEUEN CHARGE. Der Wurf rollt
   * die Transaktion zwar ohnehin zurueck; eine `chargen`-Zeile, die erst
   * entsteht und dann verschwindet, verbraucht aber eine `newId()` und macht
   * die Reihenfolge der Pruefungen von der Transaktionsgrenze abhaengig. Hier
   * haengt sie an nichts.
   *
   * ⚠️ NUR DER ZUGANG, NICHT DIE ANDEREN DREI BUCHUNGSARTEN (Entscheidung zu
   * DRK-380). `entnahme`, `umlagerung` und `korrektur` bleiben auf einem
   * deaktivierten Artikel erlaubt, und das ist kein Vergessen: „deaktivieren"
   * ist genau der Rueckfall, den der Loeschpfad anbietet, wenn ein Artikel
   * Historie hat (`kannDeaktivieren`). Wer den Abgang mitsperrte, froere den
   * Restbestand ein — er waere nur noch ueber ein Reaktivieren abzubuchen, und
   * `postenAmOrt` (`_lib/lesepfade/entnahmebox.ts`) zeigt inaktive Artikel
   * ausdruecklich weiter an, WEIL genau sie aus der Kiste genommen und
   * entsorgt werden muessen. Die Richtung ist die Asymmetrie: heraus ja,
   * hinein nein.
   */
  const stamm = tx.select({ aktiv: artikel.aktiv }).from(artikel)
    .where(eq(artikel.id, artikelId)).get();
  /*
   * ⚠️ `stamm &&` UND NICHT `!stamm?.aktiv` — ein FEHLENDER Artikel geht hier
   * bewusst DURCH. Der kuerzere Ausdruck faenge ihn mit ab und gaebe ihm den
   * Satz ueber den Schalter; wer ihn befolgt, sucht in der Verwaltung nach
   * einer Zeile, die es nicht mehr gibt. Sein Weg ist seit DRK-193 ein
   * anderer und ein geklaerter: der Einschub scheitert am Fremdschluessel
   * `chargen.artikel_id → artikel.id`, das ist ein TREIBERfehler, und der
   * gehoert hinter den Rueckfallsatz statt auf die Arbeitsflaeche
   * (`_lib/buchungAbgewiesen.ts`, geprueft in `_actions/buchung.test.ts`).
   * Diese Pruefung beantwortet eine fachliche Frage, keine Existenzfrage.
   */
  if (stamm && !stamm.aktiv) {
    throw new BuchungAbgewiesen(
      "Dieser Artikel ist deaktiviert — auf ihn geht kein Material mehr zu. " +
      "Der vorhandene Bestand lässt sich weiter entnehmen und umlagern. " +
      "Zum Auffüllen den Artikel unter „Aktiv“ wieder einschalten.",
    );
  }

  let chargeId: string;
  if (charge.art === "neu") {
    /*
     * IDA-378 — MATERIAL OHNE CHARGENNUMMER. Eine leere Nummer wird zum
     * Herkunftshinweis „ohne Nummer" (bzw. „ohne Verfall", wenn auch kein
     * Verfall da ist — dieselbe Form wie die Altdaten). Fuer diese beiden
     * Hinweise gibt es je Artikel und Verfall nur EINEN Topf: ein zweites
     * Auffuellen legt keine zweite, in FEFO ununterscheidbare Zeile an.
     */
    const nummer = charge.chargenNr.trim()
      || (istOhneVerfall(charge.verfall) ? CHARGE_OHNE_VERFALL : CHARGE_OHNE_NUMMER);
    if (nummer === CHARGE_OHNE_NUMMER || nummer === CHARGE_OHNE_VERFALL) {
      const vorhanden = tx.select({ id: chargen.id }).from(chargen)
        .where(and(
          eq(chargen.artikelId, artikelId),
          eq(chargen.chargenNr, nummer),
          eq(chargen.verfall, charge.verfall),
        ))
        .orderBy(asc(chargen.createdAt), asc(chargen.id))
        .get();
      if (vorhanden) return vorhanden.id;
    }
    chargeId = newId();
    tx.insert(chargen)
      .values({
        id: chargeId,
        artikelId,
        chargenNr: nummer,
        verfall: charge.verfall,
        createdAt: new Date(),
      })
      .run();
  } else {
    // I5 — siehe Punkt 1 im Kopf dieser Datei.
    chargeId = charge.chargeId;
    const zeile = tx.select().from(chargen).where(eq(chargen.id, chargeId)).get();
    if (!zeile || zeile.artikelId !== artikelId) {
      throw new BuchungAbgewiesen("Diese Charge gehört nicht zu diesem Artikel. Lade die Seite neu.");
    }
  }

  return chargeId;
}
