"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, type DB } from "../_db/client";
import { artikel, chargen } from "../_db/schema";
import { HANDLAGER_ID, MONAT_REGEX } from "../_lib/konstanten";
import { istAbgelaufen } from "../_lib/domain/verfall";
import { fmtVerfall, fmtVerfallLang } from "../_lib/format";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { bereichsAbweisung } from "../_lib/helferBereich";
import { requireHelferSchreibend } from "../_lib/helferZugang";
import { journalQuelle, zugangsAkteur, zugangsKennung } from "../_lib/zugangHerkunft";
import { fefoAbbuchungAnOrt, fefoAbbuchungImBereich } from "../_lib/schreibpfade/abbuchung";
import { zugangBuchen } from "../_lib/schreibpfade/zugang";
import { umlagerungAusBereich, umlagerungVonOrt } from "../_lib/schreibpfade/umlagerung";
import { abgangDerSendung, sendungsIds, zeilenDerSendung } from "../_lib/schreibpfade/sendung";
import { aktiverSchrank, handlagerOrte, lagerOrte, ortStamm, wareneingangsZiele } from "../_lib/lesepfade/orte";
import { entnahmeLager } from "../_lib/lesepfade/lager";
import type { Lagerbereich } from "../_lib/domain/orte";
import { istAktivesFahrzeug } from "../_lib/lesepfade/fahrzeuge";
import { revalidiereBestand } from "../_lib/revalidierung";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { BuchungAbgewiesen } from "../_lib/buchungAbgewiesen";
import { RIEGEL_TEXTE, leerText, type HelferErgebnis } from "../_lib/actionTypen";
import {
  ZIEL_COOKIE, ZIEL_UNGUELTIG_TEXT, ZIEL_VERALTET_TEXT, zielAusWert, type EntnahmeZiel,
} from "../_lib/entnahmeZiel";
import { cookies } from "next/headers";
// IDA-378 — Ablaufsperre und Rueckgaengig.
import { restJeChargeFuerArtikelImBereich } from "../_lib/lesepfade/bestand";
import { gegenbuchen, rueckgaengigBis } from "../_lib/schreibpfade/gegenbuchung";
import { zeileGegenbuchbar } from "../_lib/vorgang";
import { pruefSatz } from "@/core/formular/fehler";

/**
 * DIE FUENF BUCHUNGSWEGE — und warum sie in EINER Datei stehen (H7).
 *
 * `bucheZugang`, `bucheEntnahme` und `bucheUmlagerung` (DRK-338) bedienen den
 * `ArtikelDrawer` (Teil 5), `bucheEntnahmeHelfer` bedient `/a/[artikelId]`
 * (Teil 4), `bucheAuffuellung` (DRK-313) die Auffuellansicht der GF. Sie teilen
 * sich `fefoAbbuchung`, `zugangBuchen` und dieselbe Zod-Basis; zwei Dateien
 * fuer einen Buchungsvorgang waeren zwei Orte fuer dieselbe Invariante. TEIL 4
 * LEGT KEINE ZWEITE DATEI AN.
 *
 * Der Riegel ist NICHT ueberall derselbe: vier rufen `requireLagerbuchAdmin()`,
 * `bucheEntnahmeHelfer` ruft `requireHelferSchreibend(db)`. Beide stehen als
 * erste Anweisung; `_actions/guards.test.ts` (Teil 2) akzeptiert genau diese
 * zwei Formen.
 *
 * ⚠️ DIE ZWEI ERGEBNISTYPEN SIND STRUKTURELL UNVEREINBAR, und das ist Absicht:
 * `ActionErgebnis` traegt im Fehlerzweig `fehler` (+ Feldkarte fuer ein
 * Formular), `HelferErgebnis` traegt `grund` und einen FERTIGEN `text` (§7.3).
 * Wer hier `ActionErgebnis` stehen liesse, verloere in `_ui/Entnahme.tsx` den
 * Riegelgrund — und mit ihm die Entscheidung, ob ein Erneuern-Feld erscheint.
 */

/*
 * ⚠️ DIE PFADLISTE EINES ZUGANGS STEHT SEIT DRK-381 IN
 * `_lib/revalidierung.ts`, nicht mehr hier — und seit DRK-374 ist es dort die
 * Liste ALLER Flaechen, die Artikelbestand oder Buchungen zeigen, die JEDER
 * Bestandsschreiber des Moduls nimmt. Beide Tickets haben denselben Umzug
 * gemacht; DRK-374 ist die Obermenge und hat beim Merge gewonnen.
 *
 * Der Grund, der sie hier entstehen liess, gilt unveraendert und steht dort
 * ausgeschrieben: DREI RUNDEN, DREI FEHLENDE PFADE, EINE URSACHE — zwei Listen
 * fuer denselben Effekt. `bucheZugang` und `bucheAuffuellung` buchen denselben
 * Wareneingang; jede Flaeche, die danach veraltet ist, ist es fuer BEIDE.
 * Nacheinander fehlten `verwaltung/bestellung`, `verwaltung/verfall` und — als
 * die neuen Routen dazukamen — `auffuellen`.
 *
 * ⚠️ DIE AUFRUFER SIND LAENGST KEINE ZUGAENGE MEHR: `raeumeAusEntnahmebox`
 * (DRK-381) bucht eine UMLAGERUNG aus der Entnahmebox in einen Schrank,
 * `aussondern`, `inventur`, `check` und der CSV-Import schreiben ebenfalls
 * Buchungszeilen. Alle veralten dieselben Flaechen — genau die Lage, vor der
 * der alte Kommentar gewarnt hat, nur diesmal angekuendigt.
 *
 * Deshalb der Umzug nach `_lib/`: eine `"use server"`-Datei kann eine
 * Hilfsfunktion gar nicht exportieren, ohne aus ihr eine Action mit global
 * aufrufbarer Id zu machen (`guards.test.ts`).
 */

const ZugangSchema = z
  .object({
    artikelId: z.string().min(1),
    menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
    chargeId: z.string().min(1).optional(),
    neueCharge: z
      .object({
        /*
         * IDA-378 — LEER IST ERLAUBT: Material ohne aufgedruckte Nummer wird zur
         * Charge „ohne Nummer" (bzw. „ohne Verfall" bei `PSEUDO_VERFALL`); die
         * Regel samt gemeinsamem Topf steht in `zugangBuchen`.
         */
        chargenNr: z.string().trim().default(""),
        verfall: z.string().regex(MONAT_REGEX, "Der Verfall muss ein Monat sein, zum Beispiel 03/2027."),
      })
      .optional(),
    /**
     * IDA-378 — die Rueckfrage „Verfall … ist abgelaufen. Trotzdem buchen?" ist
     * beantwortet. Ohne sie weist `bucheZugang` einen Zugang auf eine
     * abgelaufene Charge ab, neu oder gewaehlt.
     */
    abgelaufenBestaetigt: z.literal(true).optional(),
    /**
     * DRK-297 — der Schrank, in den die Ware kommt. Fehlt er, landet der Zugang
     * auf der Handlager-Wurzel; das heisst „Schrank noch nicht zugeordnet" und
     * ist genau das, was jede Altbuchung bedeutet.
     */
    zielLagerortId: z.string().min(1).optional(),
  })
  .refine((v) => Boolean(v.chargeId) !== Boolean(v.neueCharge), {
    message: "Wähl genau eine Charge.",
    path: ["chargeId"],
  });

export async function bucheZugang(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = ZugangSchema.safeParse(eingabe);
    if (!geparst.success) {
      // Falle 66: eine unbrauchbare Nutzlast ist erwartbar und deshalb ein
      // RUECKGABEWERT. Der Feldfehler traegt den Grund ans Feld — der
      // Produktions-Deserialisierer wuerde aus einem Wurf einen festen englischen
      // Satz mit `digest` bauen, und `e.message` erreichte niemanden.
      const feldFehler = zodFehler(geparst.error);
      return {
        ok: false,
        fehler: pruefSatz(feldFehler),
        ...(feldFehler ? { feldFehler } : {}),
      };
    }
    const v = geparst.data;

    try {
      db.transaction((tx) => {
        /*
         * ⚠️ DER VORGANG SELBST STEHT SEIT DRK-313 IN
         * `_lib/schreibpfade/zugang.ts`, nicht mehr hier. Er hat einen ZWEITEN
         * Aufrufer bekommen (`bucheAuffuellung`, die Flaeche der GF), und an
         * ihm haengen vier Invarianten — I5, das gueltige Ziel, das Loeschen
         * der Bestellt-Markierung und seit DRK-380 der AKTIVE Artikel —, die
         * in einer zweiten Fassung still fehlen koennten. Die Begruendung je Invariante steht dort
         * ausgeschrieben.
         *
         * DIE WUERFE VON DORT ROLLEN DIE TRANSAKTION ZURUECK; der `catch`
         * unten macht daraus den Rueckgabewert (§7.3, Riegelfall) — sofern
         * sie `BuchungAbgewiesen` sind. Diese Action hat keine Vorabpruefung,
         * ihre einzige Auskunft ist der Satz von dort.
         */
        /*
         * IDA-378 — ABGELAUFENES MATERIAL NUR NACH RUECKFRAGE. Die Oberflaeche
         * fragt vorher; diese Pruefung haelt den Fall, dass sie es nicht tut.
         * Eine unbekannte Charge faellt hier durch und scheitert an I5 in
         * `zugangBuchen`.
         */
        const verfall = v.neueCharge?.verfall
          ?? tx.select({ verfall: chargen.verfall }).from(chargen)
            .where(eq(chargen.id, v.chargeId!)).get()?.verfall;
        if (verfall && !v.abgelaufenBestaetigt && istAbgelaufen(verfall, new Date())) {
          throw new BuchungAbgewiesen(
            `Verfall ${fmtVerfallLang(verfall)} ist abgelaufen – bestätige den Zugang, um trotzdem zu buchen.`,
          );
        }
        zugangBuchen(tx, {
          artikelId: v.artikelId,
          menge: v.menge,
          lagerortId: v.zielLagerortId ?? HANDLAGER_ID,
          charge: v.neueCharge
            ? { art: "neu", chargenNr: v.neueCharge.chargenNr, verfall: v.neueCharge.verfall }
            : { art: "vorhanden", chargeId: v.chargeId! },
          quelle: { quelleTyp: "oidc", quelleId: viewer.sub },
          kommentar: null,
          referenz: null,
        });
      });
    } catch (e) {
      /*
       * ⚠️ `BuchungAbgewiesen`, NICHT `Error` — DRK-193, und hier steht die
       * Begruendung fuer alle drei `catch`-Bloecke dieser Datei.
       *
       * Der Kanal SELBST ist richtig und bleibt: die Pruefungen unter der
       * Transaktion muessen werfen, weil nur ein Wurf zurueckrollt, und was
       * sie werfen, sind fertige deutsche Saetze fuer den Schirm. Ein `catch`,
       * der sie durch einen festen Satz ersetzt, nimmt der Verwaltenden die
       * einzige Auskunft, die ihr den naechsten Griff sagt — bei der Abnahme
       * (T176-A) machte genau dieser „Fix" vier Tests rot.
       *
       * Was fehlte, war die UNTERSCHEIDUNG: `e instanceof Error` ist ein
       * SQLite-Fehler ebenso wie ein eigener Wurf, und „FOREIGN KEY constraint
       * failed" nahm damit denselben Weg auf die Arbeitsflaeche. Der Sentinel
       * trennt beides am TYP und nicht an einer Liste bekannter Saetze — eine
       * solche Liste faellt still, sobald jemand einen Satz umformuliert.
       * Volle Herleitung in `_lib/buchungAbgewiesen.ts`.
       */
      return {
        ok: false,
        fehler: e instanceof BuchungAbgewiesen ? e.message : "Der Zugang konnte nicht gebucht werden. Versuch es bitte noch einmal.",
      };
    }

    /*
     * DIESELBE Liste wie in `bucheAuffuellung`, `raeumeAusEntnahmebox` und in
     * jedem anderen Bestandsschreiber — Begruendung je Flaeche steht in
     * `_lib/revalidierung.ts`. Zwei Listen fuer EINEN Vorgang waren die Ursache
     * von drei Review-Befunden in Folge, sieben Listen fuer EIN Modul die des
     * vierten (DRK-374).
     */
    revalidiereBestand();
    return { ok: true };
  });
}

/**
 * Zwei Ziele sind dasselbe, wenn ihre Art übereinstimmt — und bei einem
 * Fahrzeug zusätzlich der Lagerort. Ausgeschrieben statt als Vergleich der
 * kodierten Form: eine Änderung an der Kodierung darf diese Prüfung nicht
 * still aushebeln.
 */
function gleichesZiel(a: EntnahmeZiel, b: EntnahmeZiel): boolean {
  if (a.art !== b.art) return false;
  return a.art === "verbrauch" || a.lagerortId === (b as { lagerortId: string }).lagerortId;
}

/**
 * DRK-300 — das Ziel als DREI Zustände, hier als die zwei WÄHLBAREN.
 * Der dritte („noch nichts gewählt") ist die ABWESENHEIT des Feldes und
 * scheitert deshalb schon am `safeParse`: ein fehlendes Ziel ist kein
 * Verbrauch, sondern eine offene Entscheidung, und die bucht nicht.
 */
const ZielSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("fahrzeug"), lagerortId: z.string().min(1) }),
  z.object({ art: z.literal("verbrauch") }),
]);

const EntnahmeSchema = z.object({
  artikelId: z.string().min(1),
  menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
  kommentar: z.string().trim().optional(),
  /*
   * Optionales Ziel-Fahrzeug: gesetzt -> Umlagerung Handlager -> Fahrzeug (der
   * Verbrauch bleibt am Fahrzeug und sinkt erst beim naechsten Check);
   * leer oder Handlager -> normaler Verbrauch aus dem Handlager.
   */
  zielLagerortId: z.string().min(1).optional(),
});

export async function bucheEntnahme(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ gebucht: number }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ gebucht: number }>> => {

    const geparst = EntnahmeSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return {
        ok: false,
        fehler: pruefSatz(feldFehler),
        ...(feldFehler ? { feldFehler } : {}),
      };
    }
    const v = geparst.data;

    const quelle = { quelleTyp: "oidc" as const, quelleId: viewer.sub };
    const zielFahrzeug =
      v.zielLagerortId && v.zielLagerortId !== HANDLAGER_ID ? v.zielLagerortId : null;
    let gebucht = 0;
    /*
     * IDA-378 — EINE KENNUNG JE VORGANG (`<uuid>:n`, `_lib/schreibpfade/sendung.ts`).
     * Ohne sie faende die Gegenbuchung im Journal die Legs einer Umlagerung nur
     * ueber den Zeitstempel, und der kann zwischen den Legs eine Sekunde springen.
     */
    const neueId = sendungsIds(crypto.randomUUID());

    try {
      db.transaction((tx) => {
        if (zielFahrzeug) {
          /*
           * DREI BEDINGUNGEN, EIN SATZ. Ohne diese Pruefung entschiede der
           * Fremdschluessel — und der meldet „FOREIGN KEY constraint failed",
           * was der Verwaltenden nichts sagt. Ein INAKTIVES Fahrzeug und ein
           * zweites LAGER kaemen ueberdies ganz durch: beide existieren.
           */
          if (!istAktivesFahrzeug(tx, zielFahrzeug)) {
            throw new BuchungAbgewiesen("Das Ziel gibt es nicht mehr, oder es ist stillgelegt. Wähl eine andere Einheit.");
          }
          gebucht = umlagerungAusBereich(tx, {
            artikelId: v.artikelId,
            menge: v.menge,
            vonBereich: handlagerOrte(tx),
            nachLagerortId: zielFahrzeug,
            quelle,
            kommentar: v.kommentar ?? null,
            referenz: `entnahme-ziel:${zielFahrzeug}`,
            // IDA-378: Abgelaufenes geht auch aus der Verwaltung nicht aufs Fahrzeug.
            ohneAbgelaufene: true, neueId,
          }).umgelagert;
        } else {
          gebucht = fefoAbbuchungImBereich(tx, {
            artikelId: v.artikelId,
            menge: v.menge,
            quelle,
            kommentar: v.kommentar ?? null,
            referenz: null,
            ohneAbgelaufene: true, neueId,
          }).gebucht;
        }
      });
    } catch (e) {
      // Sentinel statt `Error` — Begruendung am `catch` von `bucheZugang`.
      return {
        ok: false,
        fehler: e instanceof BuchungAbgewiesen ? e.message : "Die Entnahme konnte nicht gebucht werden. Versuch es bitte noch einmal.",
      };
    }

    /*
     * ⚠️ HIER STANDEN BIS DRK-374 ZWEI PFADE. Eine Entnahme aendert dieselben
     * Flaechen wie ein Zugang, nur in die andere Richtung: eine leergelaufene
     * Charge faellt aus der Verfallsliste, der Handlager-Bestand kann unter den
     * Mindestbestand rutschen und die Bestellliste betreten, und die
     * Buchungszeile steht im Journal. `zielFahrzeug` traegt den Ortsschirm mit,
     * wenn die Ware auf ein Fahrzeug ging.
     */
    /*
     * IDA-378 — NULL GEBUCHT IST KEIN ERFOLG. Seit die Vorwahl Abgelaufenes
     * ueberspringt, entsteht der Fall auch bei vollem Handlager; die Schublade
     * schloss sonst still, als waere gebucht worden.
     */
    if (gebucht === 0) {
      return { ok: false, fehler: "Nichts gebucht: im Handlager liegt davon nichts Verwendbares." };
    }
    revalidiereBestand();
    return { ok: true, wert: { gebucht } };
  });
}

/**
 * DRK-338 — DIE UMLAGERUNG ZWISCHEN ZWEI ORTEN DES HANDLAGERS.
 *
 * ⚠️ DIE CHARGE IST PFLICHT, UND DAS IST DER KERN DES TICKETS. FEFO ist eine
 * ENTNAHME-Regel; beim Umraeumen gilt sie nicht. Wer eine Charge aus Schrank 1
 * in den GF-Schrank traegt, traegt DIESE — nicht die aelteste. Liesse man FEFO
 * waehlen, stuende im Journal eine andere Charge als die physisch gewanderte,
 * und zwar STILL: Netto bleibt null, der Handlager-Bestand stimmt, nur die
 * Ortsangabe je Charge ist falsch. Das Journal ist append-only; heilbar waere
 * das nicht mehr.
 *
 * ⚠️ BEIDE ENDEN LIEGEN IM HANDLAGER-BEREICH (Wurzel plus Schraenke) — die
 * Zusage „die Summe ueber den Handlager aendert sich nicht" ist damit durch
 * KONSTRUKTION wahr und nicht durch eine Pruefung, die der naechste Umbau
 * vergisst. Ein Fahrzeug ist hier weder Quelle noch Ziel: Material ans
 * Fahrzeug geht ueber `bucheEntnahme` mit Ziel-Fahrzeug, zurueck ueber die
 * Entnahmebox oder `bucheRuecklauf` (DRK-366, `_actions/ruecklauf.ts`) — ein
 * eigener Vorgang, weil er die Handlager-Summe aendert.
 *
 * ⚠️ DIE QUELLE DARF STILLGELEGT SEIN, DAS ZIEL NICHT. Genau deshalb legt man
 * einen Schrank still: um ihn auszuraeumen. Ein stillgelegter Ort als ZIEL
 * waere dagegen ein Widerspruch zur Zugangsauswahl, die ihn nicht mehr
 * anbietet.
 */
const UmlagerungSchema = z
  .object({
    artikelId: z.string().min(1),
    chargeId: z.string().min(1),
    vonLagerortId: z.string().min(1),
    nachLagerortId: z.string().min(1),
    menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
    kommentar: z.string().trim().optional(),
  })
  .refine((v) => v.vonLagerortId !== v.nachLagerortId, {
    message: "Quelle und Ziel müssen verschieden sein.",
    path: ["nachLagerortId"],
  });

/**
 * Das Praefix der manuellen Umlagerung. Es nennt das ZIEL — wie
 * `entnahme-ziel:` und aus demselben Grund: die Klammer zwischen den beiden
 * Legs braucht einen gemeinsamen Wert, und das Ziel ist der, der die beiden
 * Zeilen im Journal zusammenliest.
 *
 * ⚠️ ES BEKOMMT KEINEN EIGENEN VORGANGSTEXT (`_lib/vorgang.ts`, Tabelle):
 * „Umlagerung" ist bereits wahr und vollstaendig. Wo das Material herkommt und
 * hingeht, steht seit DRK-338 in der Spalte „Ort" — und ein Ort gehoert in eine
 * Spalte, nicht in ein Etikett.
 *
 * ⚠️ NICHT EXPORTIERT, und das ist kein Versehen: diese Datei traegt
 * `"use server"`, dort ist JEDER Export eine Action. Eine exportierte Konstante
 * ist ein Fehler, den erst die Laufzeit meldet — `guards.test.ts` faengt ihn
 * vorher ab. `entnahme-ziel:` steht aus demselben Grund als Literal daneben.
 */
const UMLAGERUNG_PRAEFIX = "umlagerung:";

export async function bucheUmlagerung(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ umgelagert: number }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ umgelagert: number }>> => {

    const geparst = UmlagerungSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return {
        ok: false,
        fehler: pruefSatz(feldFehler),
        ...(feldFehler ? { feldFehler } : {}),
      };
    }
    const v = geparst.data;

    const quelle = { quelleTyp: "oidc" as const, quelleId: viewer.sub };
    let umgelagert = 0;

    try {
      db.transaction((tx) => {
        /*
         * I5 — DIE CHARGE MUSS ZU DIESEM ARTIKEL GEHOEREN. Dieselbe Pruefung
         * wie in `bucheZugang`, aus demselben Grund: eine manipulierte Anfrage
         * buchte sonst gegen den Bestand eines anderen Artikels.
         */
        const charge = tx.select().from(chargen).where(eq(chargen.id, v.chargeId)).get();
        if (!charge || charge.artikelId !== v.artikelId) {
          throw new BuchungAbgewiesen("Diese Charge gehört nicht zu diesem Artikel. Lade die Seite neu.");
        }

        /*
         * BEIDE ENDEN IM HANDLAGER-BEREICH. Ohne diese Pruefung entschiede der
         * Fremdschluessel — und der laesst ein FAHRZEUG klaglos durch, weil es
         * eine gueltige `lagerorte.id` ist. Aus einer Umlagerung im Handlager
         * wuerde dann still eine Fahrzeugbuchung, und die Handlager-Summe
         * aenderte sich doch.
         */
        const bereich = new Set(handlagerOrte(tx));
        if (!bereich.has(v.vonLagerortId) || !bereich.has(v.nachLagerortId)) {
          throw new BuchungAbgewiesen("Umlagern geht nur zwischen Orten des Handlagers.");
        }
        const stamm = ortStamm(tx);
        if (!stamm.get(v.nachLagerortId)?.aktiv) {
          throw new BuchungAbgewiesen("Das Ziel ist stillgelegt und nimmt kein Material mehr auf. Wähl einen anderen Ort.");
        }

        umgelagert = umlagerungVonOrt(tx, {
          artikelId: v.artikelId,
          menge: v.menge,
          // GENAU DIESER ORT, nicht sein Teilbaum. Ein Bereich holte sich die
          // fehlende Menge still aus dem Nachbarschrank — seit DRK-354 haelt
          // `umlagerungVonOrt` das fest, statt es einem Prueffer zu ueberlassen.
          vonOrt: v.vonLagerortId,
          nachLagerortId: v.nachLagerortId,
          chargeId: v.chargeId,
          quelle,
          kommentar: v.kommentar ?? null,
          referenz: `${UMLAGERUNG_PRAEFIX}${v.nachLagerortId}`,
          // IDA-378: beide Legs unter EINER Kennung, sonst klammerte die
          // Gegenbuchung zwei Umlagerungen derselben Sekunde zusammen.
          neueId: sendungsIds(crypto.randomUUID()),
        }).umgelagert;

        /*
         * ⚠️ EINE TEILWEISE UMLAGERUNG WIRD ZURUECKGEROLLT, und das ist der
         * Unterschied zur Entnahme. Eine Entnahme darf kappen — was nicht da
         * ist, kann nicht entnommen werden, und der Rest ist eben null. Eine
         * Umlagerung, die kappt, behauptet dagegen etwas ueber die WIRKLICHKEIT:
         * die Person hat 5 Stueck getragen, gebucht waeren 3, und die
         * verbleibenden 2 stuenden weiter im alten Schrank. Der Buchstand waere
         * danach an BEIDEN Orten falsch, und niemand bekaeme es gesagt.
         *
         * `umgelagert` ist in diesem Fall genau der vorhandene Rest — eine
         * zweite Abfrage dafuer braucht es nicht.
         */
        if (umgelagert < v.menge) {
          const ortName = stamm.get(v.vonLagerortId)?.name ?? "diesem Ort";
          // Die EINHEIT des Artikels, nicht ein festes „Stück": das Modul
          // fuehrt sie als freien Text („Stk.", „Pkg.", „Paar"), und ein
          // erfundenes Wort in einer Fehlermeldung ist genau die Stelle, an
          // der jemand zu zaehlen anfaengt.
          const einheit = tx.select({ einheit: artikel.einheit }).from(artikel)
            .where(eq(artikel.id, v.artikelId)).get()?.einheit ?? "";
          throw new BuchungAbgewiesen(
            `In „${ortName}“ liegen nur ${umgelagert} ${einheit}`.trimEnd()
            + " dieser Charge. Es wurde nichts gebucht — bitte die Menge prüfen "
            + "oder eine Inventur erfassen.",
          );
        }
      });
    } catch (e) {
      // Sentinel statt `Error` — Begruendung am `catch` von `bucheZugang`.
      return {
        ok: false,
        fehler: e instanceof BuchungAbgewiesen ? e.message : "Die Umlagerung konnte nicht gebucht werden. Versuch es bitte noch einmal.",
      };
    }

    revalidiereBestand();
    return { ok: true, wert: { umgelagert } };
  });
}

const HelferEntnahmeSchema = z.object({
  artikelId: z.string().min(1),
  menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
  /** PFLICHT seit DRK-300 — siehe `ZielSchema`. */
  ziel: ZielSchema,
  /**
   * GENAU DIESE Charge, oder `null`/fehlend fuer FEFO ueber den Handlager —
   * DRK-418.
   *
   * ⚠️ OPTIONAL UND NICHT PFLICHT, dieselbe Abwaegung wie in `BoxSchema`
   * (`_actions/entnahmebox.ts`): wer die Packung in der Hand haelt, liest ihr
   * Verfallsdatum ab und waehlt DIESE Charge; wer sie nicht unterscheiden kann,
   * nimmt die aelteste. Eine Pflichtangabe verlangte am Regal eine Genauigkeit,
   * die die Daten nicht immer hergeben — und kostete bei JEDER Entnahme einen
   * zusaetzlichen Handgriff, auch bei den vielen Artikeln mit genau einer
   * Charge.
   *
   * ⚠️ DIE ZUGEHOERIGKEIT ZUM ARTIKEL WIRD NICHT HIER GEPRUEFT, sondern im
   * Schreibpfad: `fefoAbbuchungImBereich` sucht mit
   * `and(chargen.artikelId, chargen.id)` (`_lib/schreibpfade/abbuchung.ts`).
   * Eine fremde `chargeId` findet damit nichts, `gebucht` bleibt 0, und die
   * Antwort ist der `leer`-Zweig unten — kein 200, das luegt. Eine zweite
   * Pruefung hier waere eine zweite Wahrheit ueber dieselbe Frage.
   */
  chargeId: z.string().min(1).nullish(),
  /**
   * IDA-295 — der Schrank, dessen Ortsetikett gescannt wurde. Optional: ohne
   * ihn bucht die Entnahme FEFO ueber den ganzen Handlager wie bisher.
   */
  ortId: z.string().min(1).nullish(),
  /** IDA-358: Wiederholungsschutz (`_lib/schreibpfade/sendung.ts`). Optional für offene alte Seiten. */
  sendungId: z.string().uuid().optional(),
});

/**
 * IDA-378 — `rueckgaengigBis` (ISO) ist das Ende des Fensters, in dem dieselbe
 * Person die Entnahme am Telefon zuruecknehmen kann; `null` ohne `sendungId`
 * (eine alte, noch offene Seite), denn ohne sie gibt es nichts zu adressieren.
 */
type EntnahmeWert = { gebucht: number; rueckgaengigBis: string | null };

/**
 * DER HELFER-WEG. Einziger Aufrufer: `_ui/Entnahme.tsx` (Teil 4, §7.2) — und
 * zwar per DIREKTEM IMPORT in der Insel (DRK-375). Bis dahin kam sie als PROP
 * aus `a/[artikelId]/page.tsx`; die Begruendung war eine Reihenfolge und ist
 * abgelaufen. Falle 9 (`CLAUDE.md`): „Server Actions duerfen als
 * einzige ueber die Grenze — aber direkt importiert, nicht als Prop
 * durchgereicht."
 *
 * `requireHelferSchreibend` prueft Sitzung UND Sperrbefund (Teil 2, T25): ein
 * gesperrter Code liest im Bestand bis zu 12 Stunden weiter und darf hier auf
 * keinen Fall buchen. ⚠️ SEIN RUECKGABEWERT MUSS AUSGEWERTET WERDEN — bis zur
 * Portierung warf dieser Riegel; `await requireHelferSchreibend(db)` ohne
 * Pruefung ist typkorrekt, lint-sauber und oeffnet die Action fuer jeden.
 *
 * ⚠️ `requireLagerbuchHost` wird hier NICHT gerufen: `requireHelferSchreibend`
 * ruft ihn INTERN als erste Anweisung (Teil 1, T10). Nur so ist die Zusage
 * „jede Helfer-Action ist host-gebunden" durch KONSTRUKTION wahr und nicht
 * durch eine Liste, die die naechste Action vergisst.
 *
 * `quelleId` ist der CODE, nicht die Token-Kennung: das Journal zeigt ihn als
 * Klarnamen an (`_db/quelle.ts`, Teil 1 T13).
 */
export async function bucheEntnahmeHelfer(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<HelferErgebnis<EntnahmeWert>> {
  const riegel = await requireHelferSchreibend(db);
  if (!riegel.ok) {
    // Der Grund wandert DURCH, samt seinem fertigen Satz — die Insel darf
    // „deine Sitzung ist abgelaufen" von „dieser Code wurde gesperrt"
    // unterscheiden, und nur der erste Fall darf einen Erneuern-Knopf zeigen
    // (`darfErneuern`, _lib/actionTypen.ts).
    return { ok: false, grund: riegel.grund, text: RIEGEL_TEXTE[riegel.grund] };
  }
  /*
   * DIE KARTE AN DER EINHEIT UND DIE AN DER BOX KOMMEN HIER NICHT DURCH —
   * DRK-417.
   *
   * ⚠️ DIES IST DIE ZEILE, DIE ES BIS DRK-417 NICHT GAB, und ihr Fehlen war
   * kein Versehen: solange jeder Zugang entnehmen durfte, gab es nichts zu
   * pruefen. Seit die Reichweite am Ort haengt, ist die Entnahme der einzige
   * Bereich, dessen Riegel man vergessen KANN, ohne dass etwas anderes
   * auffaellt — die drei uebrigen hatten schon einen.
   *
   * ⚠️ SIE STEHT VOR DEM AUDIT-KONTEXT UND VOR DER VALIDIERUNG. Weiter unten
   * waere sie eine Absage, die vorher schon eine Zeile geschrieben haette.
   *
   * ⚠️ DIE REITERLEISTE UND DIE BEIDEN SEITEN SIND ANZEIGE. Diese Zeile ist der
   * Riegel: eine selbst gebaute Anfrage an diese Action kommt an keiner
   * Navigation vorbei.
   */
  const bereich = bereichsAbweisung(riegel.zugang, "entnahme");
  if (bereich) return bereich;
  return withAuditContext({ actor: zugangsAkteur(riegel.zugang) }, async (): Promise<HelferErgebnis<EntnahmeWert>> => {

    const geparst = HelferEntnahmeSchema.safeParse(eingabe);
    if (!geparst.success) {
      /*
       * ⚠️ `grund: "eingabe"`, NICHT `"netz"` (Betreiberentscheidung B4). Global
       * Constraint 12 weist `"netz"` ausschliesslich dem Client zu; es entsteht
       * NIE serverseitig. Die Verbindung STEHT hier — sie hat gerade eine
       * unbrauchbare Nutzlast geliefert, und „Keine Verbindung" waere ein
       * stiller, typkorrekter Fehlschluss auf dem Telefon der Helferin.
       */
      return {
        ok: false,
        grund: "eingabe",
        text: "Die Eingabe war unvollständig. Bitte die Seite neu laden und die Menge erneut eingeben.",
      };
    }
    const v = geparst.data;

    /*
     * IDA-358 — DIE WIEDERHOLUNG EINER SCHON GEBUCHTEN ENTNAHME, VOR jeder
     * fachlichen Pruefung: nach der ersten Buchung hat sich der Bestand bewegt
     * (und das Ziel-Cookie vielleicht auch), eine Pruefung weiter unten wiese
     * die Wiederholung ab, obwohl die Entnahme laengst im Journal steht.
     */
    if (v.sendungId) {
      const frueher = zeilenDerSendung(db, v.sendungId);
      if (frueher.length > 0) {
        if (frueher.some((z) => z.artikelId !== v.artikelId)) {
          return { ok: false, grund: "eingabe", text: "Diese Buchung gehört zu einem anderen Artikel. Bitte die Seite neu laden." };
        }
        return {
          ok: true,
          wert: { gebucht: abgangDerSendung(frueher), rueckgaengigBis: rueckgaengigBis(frueher)?.toISOString() ?? null },
        };
      }
    }

    /*
     * ⚠️ KEIN try/catch um die Transaktion, und das ist der Unterschied zu den
     * beiden Verwaltungs-Actions oben. Der Plan druckt hier
     * `catch { return { grund: "netz", … } }` ab — das erzeugte `"netz"`
     * SERVERSEITIG und verletzt damit Global Constraint 12 wortwoertlich; die
     * Insel (`_ui/Entnahme.tsx`) haelt in ihrem eigenen Kommentar fest, dass
     * `"netz"` „ausschliesslich HIER" — in IHREM `catch` — entsteht. Ein
     * Datenbankfehler ist ueberdies keine ERWARTBARE Lage im Sinn von Falle 66,
     * sondern ein Defekt; `checkAbschluss` (T75) laesst ihn aus demselben Grund
     * durchschlagen.
     */
    /*
     * ⚠️ DAS COOKIE IST DIE WAHRHEIT, DIE NUTZLAST IST DIE BEHAUPTUNG
     * (Review-Befund P1 zu PR #140, zweite Runde).
     *
     * Das Ziel kommt aus der Insel — also vom Client. Eine offene Artikelseite
     * überlebt einen Kärtchenwechsel in einem zweiten Tab: ihre Buchung träfe
     * dann mit dem NEUEN Sitzungscookie ein und trüge das ALTE Fahrzeug. Sie
     * wäre dem neuen Kärtchen zugeschrieben und ginge an das Ziel der vorigen
     * Schicht — still, und im Bestand nicht mehr aufzulösen.
     *
     * Die Bindung des Cookies an die Kärtchen-Kennung allein reicht dagegen
     * NICHT: dieser Pfad läse das Cookie sonst überhaupt nicht. Gebucht wird
     * deshalb nur, wenn beide Seiten dasselbe sagen.
     *
     * Und weil `zielAusWert` ein fremdes oder fehlendes Cookie zu `null` macht,
     * fällt derselbe Vergleich auch auf „gar nichts gemerkt" — der Zustand, in
     * dem die Insel ihren Knopf ohnehin sperrt.
     */
    const ziel: EntnahmeZiel = v.ziel;
    const gemerkt = zielAusWert(
      (await cookies()).get(ZIEL_COOKIE)?.value,
      zugangsKennung(riegel.zugang),
    );
    if (!gemerkt || !gleichesZiel(gemerkt, ziel)) {
      return { ok: false, grund: "eingabe", text: ZIEL_VERALTET_TEXT };
    }

    /*
     * DAS ZIEL WIRD VOR DER TRANSAKTION GEPRÜFT, und die Antwort ist ein
     * RÜCKGABEWERT — kein Wurf (siehe `istAktivesFahrzeug`). Ein Fahrzeug, das
     * seit der Anzeige stillgelegt oder gelöscht wurde, ist eine ERWARTBARE
     * Lage: die Wahl gilt für den ganzen Kärtchen-Zugang und überlebt damit
     * jede Änderung in der Verwaltung.
     */
    if (ziel.art === "fahrzeug" && !istAktivesFahrzeug(db, ziel.lagerortId)) {
      return { ok: false, grund: "eingabe", text: ZIEL_UNGUELTIG_TEXT };
    }

    /*
     * IDA-295 — DER GESCANNTE SCHRANK WIRD ZUERST ANGEFASST. Wer vor Schrank 1
     * steht und dort greift, hat aus Schrank 1 genommen; FEFO ueber den ganzen
     * Handlager buchte das womoeglich aus Schrank 2, und die naechste Inventur
     * faende in beiden eine Abweichung.
     *
     * ⚠️ DER REST GEHT WIE BISHER UEBER DEN HANDLAGER. Liegt laut Buch im
     * Schrank weniger, als jemand in der Hand haelt, stimmt das Buch nicht — die
     * Entnahme abzulehnen liesse die Person mit Material in der Hand und ohne
     * Buchung stehen, und der Bestand des Handlagers waere danach erst recht
     * falsch.
     *
     * ⚠️ DIE ID KOMMT VOM CLIENT UND WIRD HIER AUFGELOEST, nie geglaubt. Was kein
     * aktiver Schrank ist, faellt auf den bisherigen Weg zurueck — derselbe, den
     * jeder Aufruf ohne `ortId` nimmt.
     */
    const schrankId = aktiverSchrank(db, v.ortId)?.id ?? null;
    // IDA-456 — aus dem Lager des Regals (Schrank, Kärtchen-Ort), sonst dem Versorgungslager der Einheit.
    const lager = entnahmeLager(db, { schrankId, zugang: riegel.zugang, ziel });

    /*
     * IDA-378 — EINE ABGELAUFENE CHARGE GEHT NICHT RAUS, auch nicht ausdruecklich
     * gewaehlt. Die Insel bietet sie gar nicht an; diese Zeile faengt die offene
     * alte Seite und die selbst gebaute Anfrage. Ohne Wahl ueberspringt FEFO sie
     * (`ohneAbgelaufene` unten).
     */
    const jetzt = new Date();
    if (v.chargeId) {
      const gewaehlt = db.select({ artikelId: chargen.artikelId, verfall: chargen.verfall })
        .from(chargen).where(eq(chargen.id, v.chargeId)).get();
      if (gewaehlt && gewaehlt.artikelId === v.artikelId && istAbgelaufen(gewaehlt.verfall, jetzt)) {
        return {
          ok: false,
          grund: "eingabe",
          text: "Diese Charge ist abgelaufen und darf nicht mehr verwendet werden.",
        };
      }
    }

    let gebucht = 0;
    db.transaction((tx) => {
      const quelle = journalQuelle(riegel.zugang);
      // EINE Quelle fuer beide Durchgaenge (Schrank, dann Rest): die Nummern laufen weiter.
      const neueId = sendungsIds(v.sendungId);
      const buche = (menge: number, schrank: string | null): number =>
        ziel.art === "fahrzeug"
          ? /*
             * Der Verbrauch bleibt am FAHRZEUG und sinkt erst beim nächsten
             * Check. Beide Legs tragen `umlagerung`, damit Reporting und
             * Bestellvorschlag eine interne Verschiebung nicht als Verbrauch
             * missdeuten; die Charge wandert mit, damit das Fahrzeug die
             * Verfall-Herkunft behält.
             */
            (schrank
              ? umlagerungVonOrt(tx, {
                  artikelId: v.artikelId, menge, vonOrt: schrank,
                  nachLagerortId: ziel.lagerortId, quelle, kommentar: null,
                  referenz: `entnahme-ziel:${ziel.lagerortId}`, neueId, ohneAbgelaufene: true,
                  ...(v.chargeId ? { chargeId: v.chargeId } : {}),
                })
              : umlagerungAusBereich(tx, {
              artikelId: v.artikelId,
              menge,
              vonBereich: lagerOrte(tx, lager.id),
              nachLagerortId: ziel.lagerortId,
              quelle,
              kommentar: null,
              referenz: `entnahme-ziel:${ziel.lagerortId}`, neueId, ohneAbgelaufene: true,
              /*
               * DRK-418 — DIE WAHL GILT IN BEIDEN ZWEIGEN, und der hier ist
               * der, den man vergisst. Beim Ziel-Fahrzeug wandert die Charge
               * ausdruecklich MIT, damit das Fahrzeug die Verfall-Herkunft
               * behaelt (Absatz oben); eine Wahl, die nur im Verbrauchszweig
               * wirkte, schriebe dem Fahrzeug still die falsche Charge zu.
               */
              ...(v.chargeId ? { chargeId: v.chargeId } : {}),
            })).umgelagert
          : (schrank
            ? fefoAbbuchungAnOrt(tx, {
                artikelId: v.artikelId, menge, ort: schrank, quelle,
                kommentar: null, referenz: null, neueId, ohneAbgelaufene: true,
                ...(v.chargeId ? { chargeId: v.chargeId } : {}),
              })
            : fefoAbbuchungImBereich(tx, {
              artikelId: v.artikelId,
              menge,
              bereich: lagerOrte(tx, lager.id),
              quelle,
              kommentar: null,
              referenz: null,
              neueId,
              ohneAbgelaufene: true,
              /*
               * ⚠️ NUR SETZEN, WENN GEWAEHLT. `AbbuchungArgs.chargeId` ist
               * `string | undefined`; ein durchgereichtes `null` waere ein
               * Typfehler, und ein `chargeId: undefined` im Objektliteral
               * verhielte sich zwar gleich, legte aber nahe, hier werde
               * IMMER eine Charge bestimmt.
               */
              ...(v.chargeId ? { chargeId: v.chargeId } : {}),
            })).gebucht;
      gebucht = schrankId ? buche(v.menge, schrankId) : 0;
      if (gebucht < v.menge) gebucht += buche(v.menge - gebucht, null);
    });

    /**
     * ⚠️ DER TEUERSTE ZUSTAND DER GANZEN TABELLE AUS §7.3: „ein 200, das lügt."
     *
     * FEFO bucht, was da ist — bei leerem Handlager sind das null Stueck. Der
     * Bestand macht daraus eine Erfolgsmeldung mit Haken („Entnahme gebucht:
     * 0 × Mullbinde", `HelferEntnahme.tsx:26-27`, `:55`), und die Helferin geht
     * mit leeren Haenden und einem gruenen Chip zum Fahrzeug.
     *
     * `gebucht === 0` ist deshalb ein FEHLERZWEIG, kein Erfolg — und zwar mit
     * dem Artikelnamen im Satz, weil der Server ihn hat und die Insel ihn sonst
     * raten muesste. Auflage A1 aus Teil 4, §6.3.
     */
    if (gebucht === 0) {
      const name =
        db.select({ name: artikel.name }).from(artikel).where(eq(artikel.id, v.artikelId)).get()
          ?.name ?? "diesem Artikel";
      // IDA-378 — liegt nur noch Abgelaufenes da, sagt der Satz das; „nichts
      // mehr" schickte die Person an ein Fach, in dem Packungen liegen.
      if (nurAbgelaufenes(db, v.artikelId, jetzt, lagerOrte(db, lager.id))) {
        return {
          ok: false,
          grund: "leer",
          text: `Von ${name} liegt im ${lager.name} nur noch Abgelaufenes. Bitte der Verwaltung melden.`,
        };
      }
      return { ok: false, grund: "leer", text: leerText(name, lager.name) };
    }

    revalidiereBestand();
    const zeilen = v.sendungId ? zeilenDerSendung(db, v.sendungId) : [];
    return { ok: true, wert: { gebucht, rueckgaengigBis: rueckgaengigBis(zeilen)?.toISOString() ?? null } };
  });
}

/**
 * DRK-313 — DER FUENFTE BUCHUNGSWEG: AUFFUELLEN DES HANDLAGERS.
 *
 * ⚠️ ER BUCHT DENSELBEN VORGANG WIE `bucheZugang` UND EINEN ANDEREN ALS
 * `bucheEntnahme` MIT ZIEL-FAHRZEUG. Das ist der Satz, der die beiden
 * Abgrenzungen des Tickets traegt:
 *
 *  * Gegenueber dem Drawer der Verwaltung: derselbe Wareneingang, dieselbe
 *    Zeile im Journal (`typ: "zugang"`, `referenz: null`), nur eine andere
 *    Flaeche davor. Deshalb KEIN eigenes Referenz-Praefix und kein eigener
 *    Vorgangstext — der Weg, auf dem jemand bucht, ist keine fachliche
 *    Eigenschaft der Buchung, und ein zweites Etikett im Journal liesse
 *    denselben Vorgang doppelt gefuehrt aussehen.
 *  * Gegenueber der Entnahme mit Ziel-Fahrzeug: DIE RICHTUNG IST UMGEKEHRT.
 *    Dort verlaesst Material das Handlager, hier kommt es hinein. Ein Fahrzeug
 *    ist hier weder Quelle noch Ziel; Fahrzeug -> Schrank ist `bucheRuecklauf`
 *    (DRK-366), die Entnahmebox DRK-314.
 *
 * ⚠️ DER RIEGEL IST `requireLagerbuchAdmin()`, UND DAS IST DIE ANTWORT AUF DIE
 * OFFENE FRAGE „GF" (DRK-313, Betreiberentscheidung im Ticket): GF ist das
 * ANGEMELDETE Konto in der Lagerbuch-Gruppe — dieselbe eine Stufe, die auch
 * `/verwaltung` gatet. KEINE zweite Gruppe. Eine neue Gruppe muesste in Pocket
 * ID existieren, BEVOR die Funktion ausgerollt wird; tut sie das nicht, ist die
 * Flaeche am Rollout-Tag fuer alle tot, und zwar still. Enger schneiden geht
 * spaeter jederzeit. Die fachliche Kraft der Anforderung — „mit einem Kaertchen
 * fuellt niemand auf" — ist damit erfuellt: `requireHelferSchreibend` kommt hier
 * NICHT vor, ein Kaertchen erreicht diese Action also auf keinem Weg.
 *
 * ⚠️ DER ERGEBNISTYP IST `HelferErgebnis`, NICHT `ActionErgebnis`, obwohl der
 * Riegel der der Verwaltung ist. Die Insel davor ist im Entnahme-Stil gebaut
 * und zeigt einen FERTIGEN Satz vom Server (§7.3); `feldFehler` hat dort nichts,
 * woran es haengen koennte. `grund` ist in allen abgewiesenen Lagen `"eingabe"`
 * — die beiden Sperrgruende gibt es auf diesem Weg nicht, und `"netz"` entsteht
 * ausschliesslich im Client (Global Constraint 12).
 */
const AuffuellSchema = z.object({
  artikelId: z.string().min(1),
  menge: z.coerce.number().int("Die Menge muss eine ganze Zahl sein.").positive("Die Menge muss mindestens 1 sein."),
  /**
   * PFLICHT, anders als in `ZugangSchema`. Dort ist ein fehlendes Ziel der
   * Altbestand („Schrank noch nicht zugeordnet"); hier ist die Wurzel eine
   * ZEILE der Auswahl und wird gewaehlt wie jeder Schrank. Ein fehlendes Feld
   * ist deshalb keine Vorgabe, sondern eine offene Entscheidung — und die bucht
   * nicht (dieselbe Regel wie beim Entnahme-Ziel, DRK-300).
   */
  zielLagerortId: z.string().min(1),
  charge: z.discriminatedUnion("art", [
    z.object({ art: z.literal("vorhanden"), chargeId: z.string().min(1) }),
    z.object({
      art: z.literal("neu"),
      /**
       * IDA-378 — DARF LEER SEIN: Material ohne aufgedruckte Nummer. Aus dem
       * Leerwert macht `zugangBuchen` den Hinweis „ohne Nummer" (bzw. „ohne
       * Verfall" bei `PSEUDO_VERFALL`) und nimmt dafuer je Verfall EINEN Topf.
       */
      chargenNr: z.string().trim(),
      verfall: z.string().regex(MONAT_REGEX, "Der Verfall muss ein Monat sein, zum Beispiel 03/2027."),
    }),
  ]),
  /**
   * IDA-378 — die Insel hat „Verfall … ist abgelaufen" gezeigt und die Person
   * hat „Trotzdem buchen" getippt. Ohne das Feld weist die Action eine
   * abgelaufene Charge ab (s. `istAbgelaufen` unten).
   */
  abgelaufenBestaetigt: z.literal(true).optional(),
  /** IDA-358: Wiederholungsschutz (`_lib/schreibpfade/sendung.ts`). */
  sendungId: z.string().uuid().optional(),
});

export async function bucheAuffuellung(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<HelferErgebnis<{ gebucht: number; ziel: string; chargeId: string }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext(
    { actor: auditActor(viewer) },
    async (): Promise<HelferErgebnis<{ gebucht: number; ziel: string; chargeId: string }>> => {
      const geparst = AuffuellSchema.safeParse(eingabe);
      if (!geparst.success) {
        return {
          ok: false,
          grund: "eingabe",
          text:
            "Die Eingabe war unvollständig. Bitte die Seite neu laden und " +
            "Charge, Menge und Schrank erneut eingeben.",
        };
      }
      const v = geparst.data;

      // IDA-358: eine schon gebuchte Sendung antwortet mit damals — VOR den
      // Pruefungen unten (der Artikel koennte inzwischen deaktiviert sein).
      if (v.sendungId) {
        const frueher = zeilenDerSendung(db, v.sendungId)[0];
        if (frueher) {
          if (frueher.artikelId !== v.artikelId) {
            return { ok: false, grund: "eingabe", text: "Diese Buchung gehört zu einem anderen Artikel. Bitte die Seite neu laden." };
          }
          const name = wareneingangsZiele(db).find((o) => o.id === frueher.lagerortId)?.name
            ?? ortStamm(db).get(frueher.lagerortId)?.name ?? "";
          return { ok: true, wert: { gebucht: frueher.menge, ziel: name, chargeId: frueher.chargeId } };
        }
      }

      /*
       * ⚠️ DIE DREI ERWARTBAREN LAGEN WERDEN VOR DER TRANSAKTION GEPRUEFT und
       * als SATZ beantwortet, nicht als Wurf. `zugangBuchen` bzw. der
       * Fremdschluessel pruefen sie noch einmal und werfen dabei — das ist die
       * letzte Bank gegen eine manipulierte Nutzlast, nicht die Erklaerung fuer
       * die Person davor.
       *
       * Alle drei entstehen ohne Zutun: die Seite rendert, jemand legt in der
       * Verwaltung einen Schrank still, loescht eine Charge oder den Artikel,
       * und erst danach wird gebucht. Das Fenster bleibt — es gibt keinen
       * Zustand, in dem eine gerenderte Auswahl und die Datenbank dauerhaft
       * dasselbe sagen —, und genau deshalb steht die Pruefung auch INNEN noch
       * einmal.
       */

      /*
       * ⚠️ DER ARTIKEL SELBST — Codex-Befund P2 zu PR #174, und die Lage ist
       * ENGER, ALS SIE AUSSIEHT: `pruefeArtikel` (`_actions/loeschen.ts`)
       * laesst einen Artikel nur loeschen, wenn er NULL Chargen und NULL
       * Buchungen hat. Loeschbar ist damit genau der frisch angelegte Artikel —
       * und das ist genau der, den diese Flaeche mit „Neue Charge" befuellt.
       *
       * ⚠️ OHNE DIESE PRUEFUNG SCHLUEGE DER FALL ALS „KEINE VERBINDUNG" DURCH,
       * und das waere die falsche Auskunft: der `chargen`-Einschub wirft am
       * Fremdschluessel, der Wurf verlaesst die Action (hier steht bewusst kein
       * try/catch, s. u.), und die Insel setzt in ihrem `catch` `"netz"` —
       * Global Constraint 12. Die Person laedt dann neu in der Annahme, es habe
       * am Netz gelegen, und trifft die Ursache nur zufaellig.
       *
       * ⚠️ GEPRUEFT WIRD FUER BEIDE CHARGEN-ARTEN, obwohl der Zweig
       * „vorhandene Charge" heute nicht hineinlaufen KANN — eine lebende Charge
       * beweist, dass der Artikel die Loeschpruefung gar nicht bestanden haette.
       * Dieser Beweis haengt aber an einer fremden Bedingung: lockert
       * `pruefeArtikel` je (etwa auf „nur Buchungen zaehlen"), faellt er still,
       * und der zweite Zweig haette dieselbe Luecke ohne eine Zeile Aenderung
       * hier. Eine Abfrage fuer beide Arten kostet nichts und haengt an nichts.
       */
      const artikelZeile = db.select({ id: artikel.id, aktiv: artikel.aktiv }).from(artikel)
        .where(eq(artikel.id, v.artikelId)).get();
      if (!artikelZeile) {
        return {
          ok: false,
          grund: "eingabe",
          text:
            "Diesen Artikel gibt es nicht mehr — er wurde gelöscht. Bitte die " +
            "Seite neu laden; der Bestand ist davon nicht betroffen.",
        };
      }
      /*
       * ⚠️ DER DEAKTIVIERTE ARTIKEL — DRK-380, und er ist auf DIESER Flaeche
       * nur ueber einen gemerkten Link oder einen Regal-QR erreichbar: die
       * Artikelliste unter `/auffuellen` filtert inaktive weg
       * (`artikelListe` ohne `inklInaktiv`). Das Fenster ist trotzdem echt —
       * die Seite rendert, jemand legt den Artikel in der Verwaltung still,
       * und erst danach wird gebucht.
       *
       * ⚠️ DER SATZ NENNT DEN WEG ZURUECK, nicht nur die Lage. Wer hier steht,
       * hat den Karton in der Hand; „geht nicht" ohne Ausgang laesst ihn mit
       * Material stehen, das er nirgends verbuchen kann. Die Verwaltung ist
       * der einzige Ort, an dem der Schalter sitzt.
       */
      if (!artikelZeile.aktiv) {
        return {
          ok: false,
          grund: "eingabe",
          text:
            "Dieser Artikel ist deaktiviert — auf ihn geht kein Material mehr zu. " +
            "Der vorhandene Bestand lässt sich weiter entnehmen. Soll wieder " +
            "aufgefüllt werden, muss die Verwaltung den Artikel zuerst aktivieren.",
        };
      }

      // IDA-450: Handlager oder Bund-Lager, dieselbe Liste wie die Auswahl der Seite.
      const ziel = wareneingangsZiele(db).find((o) => o.id === v.zielLagerortId);
      if (!ziel) {
        return {
          ok: false,
          grund: "eingabe",
          text:
            "Dieser Schrank nimmt kein Material mehr auf — er wurde stillgelegt " +
            "oder gelöscht. Bitte die Seite neu laden und einen anderen wählen.",
        };
      }

      let verfall = v.charge.art === "neu" ? v.charge.verfall : "";
      if (v.charge.art === "vorhanden") {
        const zeile = db.select().from(chargen).where(eq(chargen.id, v.charge.chargeId)).get();
        if (!zeile || zeile.artikelId !== v.artikelId) {
          return {
            ok: false,
            grund: "eingabe",
            text:
              "Diese Charge gehört nicht mehr zu diesem Artikel. Bitte die Seite " +
              "neu laden und die Charge erneut wählen.",
          };
        }
        verfall = zeile.verfall;
      }

      /*
       * IDA-378 — ABGELAUFENES MATERIAL NUR NACH RUECKFRAGE. Die Insel fragt
       * selbst; diese Pruefung faengt eine Seite, die vor dem Monatswechsel
       * geladen wurde, und jeden Aufruf ohne die Insel davor.
       */
      if (!v.abgelaufenBestaetigt && istAbgelaufen(verfall, new Date())) {
        return {
          ok: false,
          grund: "eingabe",
          text: `Verfall ${fmtVerfall(verfall)} ist abgelaufen — bestätige das Auffüllen mit „Trotzdem buchen“.`,
        };
      }

      /*
       * ⚠️ KEIN try/catch UM DIE TRANSAKTION — dieselbe Begruendung wie bei
       * `bucheEntnahmeHelfer`: `"netz"` entsteht ausschliesslich im Client, und
       * ein Datenbankfehler ist kein erwartbarer Betriebsfall, sondern ein
       * Defekt. Er darf durchschlagen.
       */
      /*
        * ⚠️ DIE CHARGE FAEHRT ZURUECK, UND DAS IST KEINE BEQUEMLICHKEIT
        * (Codex-Befund P1 zu PR #174). Eine Lieferung wird ueblicherweise auf
        * MEHRERE Schraenke verteilt, also mehrfach nacheinander gebucht. Bliebe
        * die Insel danach auf „Neue Charge" stehen, legte der zweite Griff eine
        * ZWEITE `chargen`-Zeile mit derselben Nummer und demselben Verfall an:
        * es gibt keinen Eindeutigkeitsindex auf `(artikel_id, chargen_nr)`
        * (nachgesehen in `_db/migrations/`, nicht vermutet). Eine physische
        * Charge zerfiele damit in mehrere, in FEFO nicht unterscheidbare
        * Toepfe — still, denn jede Buchung fuer sich gelingt.
        */
      let chargeId = v.charge.art === "vorhanden" ? v.charge.chargeId : "";
      db.transaction((tx) => {
        chargeId = zugangBuchen(tx, {
          artikelId: v.artikelId,
          menge: v.menge,
          lagerortId: v.zielLagerortId,
          charge: v.charge,
          // Die Person ist angemeldet — das Journal traegt ihren `sub` und zeigt
          // ihren Klarnamen (`_db/quelle.ts`), nicht ein Kaertchen-Label.
          quelle: { quelleTyp: "oidc", quelleId: viewer.sub },
          kommentar: null,
          referenz: null,
          ...(v.sendungId ? { id: sendungsIds(v.sendungId)() } : {}),
        }).chargeId;
      });

      // DIESELBE Liste wie in `bucheZugang` — es ist derselbe Vorgang, nur
      // eine andere Flaeche davor. Sie liegt in `_lib/revalidierung.ts`, weil
      // laengst nicht nur die Zugangswege denselben Bestand aendern.
      revalidiereBestand();
      // Der ZIELNAME kommt aus dem Server, nicht aus der Insel: dort laege er
      // als Anzeigewert vor, und ein umbenannter Schrank stuende im Beleg noch
      // unter seinem alten Namen.
      return { ok: true, wert: { gebucht: v.menge, ziel: ziel.name, chargeId } };
    },
  );
}

/** IDA-378 — liegt im Lager (IDA-456: dem der Entnahme) Bestand, aber ausschliesslich abgelaufener? */
function nurAbgelaufenes(db: DB, artikelId: string, jetzt: Date, bereich: Lagerbereich): boolean {
  const rest = restJeChargeFuerArtikelImBereich(db, artikelId, bereich);
  const ids = [...rest].filter(([, n]) => n > 0).map(([id]) => id);
  if (ids.length === 0) return false;
  const verfall = new Map(db.select({ id: chargen.id, verfall: chargen.verfall }).from(chargen)
    .where(eq(chargen.artikelId, artikelId)).all().map((c) => [c.id, c.verfall] as const));
  return ids.every((id) => istAbgelaufen(verfall.get(id) ?? "", jetzt));
}

const RueckgaengigSchema = z.object({ sendungId: z.string().uuid() });

/** Ein Satz fuer „gibt es nicht / ist keine Entnahme" — die Insel unterscheidet das nicht. */
const NICHT_ZUZUORDNEN = "Diese Entnahme lässt sich nicht mehr zuordnen.";

/**
 * IDA-378 — „RÜCKGÄNGIG" NACH EINER ENTNAHME AM TELEFON.
 *
 * Adressiert wird die SENDUNG (IDA-358): ihre Zeilen heissen `<sendungId>:n`,
 * die Gegenbuchung schreibt zu jeder `storno:<id>`
 * (`_lib/schreibpfade/gegenbuchung.ts`).
 *
 * ⚠️ DREI SCHRANKEN, alle serverseitig: derselbe Riegel wie beim Buchen, nur
 * derselbe ZUGANG (Kärtchen-Code bzw. Konto, verglichen an den Journalzeilen)
 * und nur 10 Minuten. Ein anderes Kärtchen nimmt keine fremde Entnahme zurück;
 * was später auffällt, gegenbucht die Verwaltung im Journal.
 */
export async function macheEntnahmeRueckgaengig(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<HelferErgebnis<{ zurueck: number }>> {
  const riegel = await requireHelferSchreibend(db);
  if (!riegel.ok) {
    return { ok: false, grund: riegel.grund, text: RIEGEL_TEXTE[riegel.grund] };
  }
  // Dieselbe Reichweite wie das Buchen — Begruendung an `bucheEntnahmeHelfer`.
  const bereich = bereichsAbweisung(riegel.zugang, "entnahme");
  if (bereich) return bereich;
  return withAuditContext({ actor: zugangsAkteur(riegel.zugang) }, async (): Promise<HelferErgebnis<{ zurueck: number }>> => {
    const geparst = RueckgaengigSchema.safeParse(eingabe);
    if (!geparst.success) return { ok: false, grund: "eingabe", text: NICHT_ZUZUORDNEN };
    const zeilen = zeilenDerSendung(db, geparst.data.sendungId);
    if (zeilen.length === 0 || !zeilen.every(zeileGegenbuchbar)) {
      return { ok: false, grund: "eingabe", text: NICHT_ZUZUORDNEN };
    }
    const quelle = journalQuelle(riegel.zugang);
    if (!zeilen.every((z) => z.quelleTyp === quelle.quelleTyp && z.quelleId === quelle.quelleId)) {
      return { ok: false, grund: "eingabe", text: "Rückgängig machen kann nur, wer die Entnahme gebucht hat." };
    }
    const bis = rueckgaengigBis(zeilen);
    if (!bis || bis.getTime() < Date.now()) {
      return {
        ok: false,
        grund: "eingabe",
        text: "Die 10 Minuten für Rückgängig sind vorbei. Die Verwaltung kann die Entnahme gegenbuchen.",
      };
    }
    /*
     * Nur die fachliche Absage aus `gegenbuchen` wird zum Satz; ein
     * Datenbankfehler schlaegt durch (dieselbe Regel wie beim Buchen).
     */
    let zurueck = 0;
    try {
      db.transaction((tx) => {
        zurueck = gegenbuchen(tx, { zeilen, quelle }).gegengebucht;
      });
    } catch (e) {
      if (e instanceof BuchungAbgewiesen) return { ok: false, grund: "eingabe", text: e.message };
      throw e;
    }
    revalidiereBestand();
    return { ok: true, wert: { zurueck } };
  });
}
