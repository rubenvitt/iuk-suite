"use server";
import { withAuditContext, auditActor, auditEvent } from "@/core/audit/server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { pruefeBarcodeFrei } from "../_db/barcode";
import { getDb, type DB } from "../_db/client";
import {
  bzGeraete,
  bzKontrollen,
  lagerorte,
  newId,
} from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { normalisiereBarcode } from "../_lib/barcode";
import { istEntnahmebox, MONAT_REGEX } from "../_lib/konstanten";
import { BEACHTUNG_HINWEIS_MAX, HIORG_ID_MAX } from "../_lib/grenzen";
import {
  beachtungsFelder,
  bewerteKontrolle,
  bzBeachtung,
  bzKontrollPflicht,
  fehlendeKontrollwerte,
} from "../_lib/domain/bz";
import { bzGeraetByBarcode } from "../_lib/lesepfade/bz";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { lagerbuchAbgleichen } from "@/app/m/wartung/_lib/lagerbuchLauf";
import { pruefFehler, pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

const LISTENPFAD = "/m/lagerbuch/verwaltung/bz";
const LAGERORT_FEHLER = "Diesen Standort gibt es nicht mehr, oder er ist stillgelegt. Wähl einen anderen.";
const BARCODE_FEHLER = "Diesen Barcode hat schon ein anderes Gerät.";
const BZ_GERAET_FEHLER = "Dieses BZ-Gerät gibt es nicht mehr. Lade die Seite neu.";

const GeraetSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Der Name fehlt."),
  barcode: z.string().trim().optional(),
  /** IDA-541: freiwillig. Fehlt das Feld (Formular von vorher), bleibt der gespeicherte Wert. */
  hiorgId: z.string().trim().max(HIORG_ID_MAX, `Die HiOrg-ID darf höchstens ${HIORG_ID_MAX} Zeichen lang sein.`).optional(),
  lagerortId: z.string().min(1, "Wähl einen Standort."),
  /** IDA-433: das Fach auf der Einheit; leer = keins. */
  fachLabel: z.string().trim().max(80, "Das Fach darf höchstens 80 Zeichen lang sein.").optional(),
  streifenLot: z.string().trim().optional(),
  level1Label: z.string().trim().optional(),
  level1Min: z.coerce.number().int("Die Untergrenze von Level 1 muss eine ganze Zahl sein.").optional(),
  level1Max: z.coerce.number().int("Die Obergrenze von Level 1 muss eine ganze Zahl sein.").optional(),
  level2Label: z.string().trim().optional(),
  level2Min: z.coerce.number().int("Die Untergrenze von Level 2 muss eine ganze Zahl sein.").optional(),
  level2Max: z.coerce.number().int("Die Obergrenze von Level 2 muss eine ganze Zahl sein.").optional(),
});

const AktivSchema = z.object({
  id: z.string().min(1),
  aktiv: z.boolean(),
});

/**
 * IDA-379: ein geleertes Zahlenfeld kommt als `null` (oder `""`) an, und
 * `z.coerce.number()` machte daraus still eine 0 — die Pflichtpruefung saehe
 * dann einen Messwert, wo keiner war. Leer wird deshalb vorher `undefined`;
 * eine eingegebene 0 bleibt 0.
 */
const messwert = z.preprocess(
  (wert) => (wert === null || wert === "" ? undefined : wert),
  z.coerce.number().int("Der Messwert muss eine ganze Zahl sein.").optional(),
);

const KontrolleSchema = z.object({
  geraetId: z.string().min(1),
  level1Wert: messwert,
  level2Wert: messwert,
  kompresseVerfall: z.string()
    .regex(MONAT_REGEX, "Der Verfall muss ein Monat sein, zum Beispiel 03/2027.")
    .optional(),
  sticks: z.coerce.number().int("Die Anzahl der Teststreifen muss eine ganze Zahl sein.").min(0, "Die Anzahl der Teststreifen darf nicht unter 0 liegen.").max(9999, "Die Anzahl der Teststreifen darf höchstens 9999 sein.").default(0),
  lanzetten: z.coerce.number().int("Die Anzahl der Lanzetten muss eine ganze Zahl sein.").min(0, "Die Anzahl der Lanzetten darf nicht unter 0 liegen.").max(9999, "Die Anzahl der Lanzetten darf höchstens 9999 sein.").default(0),
  batterieGewechselt: z.coerce.boolean().default(false),
  kommentar: z.string().trim().optional(),
  /**
   * DRK-311. ⚠️ EIGENES FELD, NICHT AUS `kommentar` ABGELEITET. Die
   * Gespraechsnotiz sagt „Nicht jede Bemerkung automatisch als Warnung
   * interpretieren" — „Streifen nachbestellt" ist kein Missstand. Wer hier
   * spart, macht aus jedem Kommentar einen gelben Status und aus dem gelben
   * Status ein Rauschen, das niemand mehr liest.
   */
  beachtung: z.coerce.boolean().default(false),
  /** IDA-358: die Sendungs-ID des Geraets wird die ID der Kontrolle — Wiederholungsschutz. */
  sendungId: z.string().uuid().optional(),
});

/**
 * ⚠️ DIESELBE GRENZE AUF BEIDEN WEGEN. Der Kommentar einer Kontrolle ist ein
 * Nachweisfeld und bleibt ungedeckelt — sobald er aber als Beachtungshinweis
 * ans Geraet wandert, gilt fuer ihn, was auch `beachtungSetzen` verlangt.
 * Sonst schreibt der eine Weg einen Wert, den der andere nicht mehr annimmt.
 *
 * ⚠️ SIE STEHT VOR `BeachtungSchema`, und das ist keine Stilfrage: das Schema
 * liest die Meldung beim IMPORT des Moduls. Eine Zeile weiter unten laege sie
 * in der temporalen Totzone, und jeder Aufruf dieser Datei — alle fuenf Actions
 * — endete in einem ReferenceError.
 */
const HINWEIS_ZU_LANG =
  `Der Hinweis darf höchstens ${BEACHTUNG_HINWEIS_MAX} Zeichen lang sein.`;

/**
 * ⚠️ EIN LEERER HINWEIS IST DAS AUFHEBEN, nicht ein Fehler. Das ist der ganze
 * Weg zurueck: die Spalte traegt Zustand UND Begruendung in einem Feld
 * (`_db/schema.ts`), also heisst „kein Text" genau „keine Beachtung mehr".
 */
const StornoSchema = z.object({
  kontrolleId: z.string().min(1),
});

const BeachtungSchema = z.object({
  geraetId: z.string().min(1),
  hinweis: z.string().trim().max(BEACHTUNG_HINWEIS_MAX, HINWEIS_ZU_LANG).optional(),
});

const BEACHTUNG_OHNE_TEXT =
  "Bitte kurz aufschreiben, was zu beachten ist — ohne Hinweis ist der gelbe Status nicht zu verstehen.";


type FehlerErgebnis = Extract<ActionErgebnis, { ok: false }>;

function validierungsFehler(e: unknown): FehlerErgebnis {
  const feldFehler = zodFehler(e);
  return {
    ok: false,
    fehler: pruefSatz(feldFehler),
    ...(feldFehler ? { feldFehler } : {}),
  };
}

function festerFehler(fehler: string): FehlerErgebnis {
  return { ok: false, fehler };
}

function barcodeFehler(): FehlerErgebnis {
  return {
    ok: false,
    fehler: BARCODE_FEHLER,
    feldFehler: { barcode: BARCODE_FEHLER },
  };
}

function orNull<T>(value: T | undefined): T | null {
  return value === undefined || value === "" ? null : value;
}

/**
 * ⚠️ DIE ERFASSUNGSSEITE GEHOERT DAZU, UND ZWAR FUER JEDE DIESER ACTIONS
 * (Reviewrunde 3). `/bz/<id>/kontrolle` liest die Geraetezeile: die
 * Level-Beschriftungen samt Referenzbereichen UND seit DRK-311 den Merker, ob
 * schon ein Beachtungshinweis steht. Sie stand hier nicht — mit zwei Folgen,
 * von denen die zweite still ist:
 *
 *  * Nach „Beachtung erforderlich: ja" bleibt das Formular stehen und setzt
 *    sich zurueck. Ohne diese Zeile behauptet der Erklaertext darunter
 *    weiterhin, es gebe keinen Hinweis — und ein zweites „ja" ersetzt den
 *    gerade erst gesetzten Vermerk, ohne die Ersetzung anzukuendigen.
 *  * Wer die Referenzbereiche aendert, sieht auf der Erfassungsseite noch die
 *    alten Grenzen in den Feldbeschriftungen, waehrend die Bewertung schon
 *    gegen die neuen rechnet.
 *
 * Beides betrifft dieselbe Zeile, also gehoert der Pfad in den gemeinsamen
 * Helfer und nicht in einen einzelnen Aufrufer.
 */
function revalidate(id: string) {
  revalidatePath(LISTENPFAD);
  revalidatePath(verwaltungDetailPfadIntern("bz", id));
  revalidatePath(verwaltungDetailPfadIntern("bz", id, "kontrolle"));
}

/**
 * DAS AUSDRUECKLICHE PROTOKOLLEREIGNIS ZUR BEACHTUNG — DRK-311, Reviewrunde 3.
 *
 * ⚠️ DER DATENBANK-TRIGGER ALLEIN BEANTWORTET DIE FRAGE NICHT. `audit_bz_geraete_update`
 * schreibt `action: "update"`, `objectType: "bz_geraete"` — dieselbe Zeile wie
 * bei einer Namensaenderung, einem neuen Referenzbereich oder dem
 * Aktiv-Schalter. Das Ereignisschema traegt keine Spaltenliste
 * (`core/audit/types.ts`), also ist aus dem Protokoll NICHT zu lesen, ob jemand
 * einen Aufmerksamkeitshinweis gesetzt, umformuliert oder aufgehoben hat.
 *
 * Genau das war aber die Begruendung dafuer, die Beachtung ans GERAET zu haengen
 * statt in die append-only Kontrolltabelle. Die Begruendung traegt erst mit
 * diesem Ereignis; ohne es waere sie eine Behauptung gewesen.
 *
 * ⚠️ `delete` FUERS AUFHEBEN, `update` FUERS SETZEN UND UMFORMULIEREN. Die
 * Aktionsliste ist fest (`AUDIT_ACTIONS`); „aufgehoben" ist unter ihnen am
 * ehesten ein Loeschen, und es ist die Unterscheidung, die jemand beim
 * Nachsehen wirklich braucht.
 *
 * ⚠️ DER HINWEISTEXT STEHT NICHT IM EREIGNIS. Das Protokoll fuehrt Objekte,
 * keine Inhalte — und der Text kann ein Geraet beschreiben, das gerade jemand
 * bemaengelt hat.
 *
 * ⚠️ NUR WENN SICH ETWAS AENDERT, und das ist keine Sparsamkeit, sondern
 * Richtigkeit (Reviewrunde 4). Zwei Personen sehen dasselbe Geraeteblatt; eine
 * hebt die Beachtung auf, die andere drueckt auf ihrem VERALTETEN Stand
 * ebenfalls „Aufheben". Ohne diese Zeile schriebe der zweite Klick — der `NULL`
 * ueber `NULL` legt — ein zweites `delete`, und das Protokoll nennt als
 * Urheberin die Person, die gar nichts mehr aufgehoben hat. Die Antwort auf
 * „wer war das?" waere dann falsch, und zwar genau in dem Feld, wegen dessen
 * dieses Ereignis ueberhaupt existiert.
 *
 * Der Datenbank-Trigger macht es fuer seine Zeile schon richtig: sein `WHEN`
 * vergleicht jede Spalte einzeln, ein UPDATE ohne Wertaenderung feuert ihn
 * nicht. Das ausdrueckliche Ereignis muss dieselbe Regel selbst mitbringen.
 */
function protokolliereBeachtung(
  geraetId: string,
  vorher: string | null,
  nachher: string | null,
): void {
  if (vorher === nachher) return;
  auditEvent({
    module: "lagerbuch",
    action: nachher === null ? "delete" : "update",
    objectType: "bz_beachtung",
    objectRef: geraetId,
    result: "success",
    origin: "server",
  });
}

function bzGeraetExistiert(db: DB, id: string): boolean {
  return Boolean(db.select({ id: bzGeraete.id }).from(bzGeraete)
    .where(eq(bzGeraete.id, id))
    .get());
}

/**
 * Die drei Geraete-Actions tragen absichtlich dieselben Namen wie die
 * generischen Geraete-Actions: gleicher Vorgang, eigener Fachbereich.
 */
export async function geraetSpeichern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    const geparst = GeraetSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const id = v.id ?? newId();
    const barcode = orNull(v.barcode);

    try {
      if (v.id && !bzGeraetExistiert(db, v.id)) {
        return festerFehler(BZ_GERAET_FEHLER);
      }

      /*
       * ⚠️ DIE ENTNAHMEBOX IST KEIN STANDORT (DRK-314, Codex-Review zu PR #175).
       * Sie ist ein aktiver Lagerort und käme durch die `aktiv`-Probe darunter
       * klaglos durch — die Auswahl im Formular bietet sie zwar nicht an, aber
       * eine Server Action ist ein EIGENER Einstiegspunkt, und eine selbst
       * gebaute Anfrage erreicht sie unabhängig davon, welche Seite sie eingebaut
       * hat. Der Fehlgriff wäre STILL: das Gerät stünde dauerhaft an einem Ort,
       * den kein Check besucht, und verschwände damit aus dem Fahrzeugcheck,
       * ohne dass irgendwo etwas rot wird.
       *
       * Die Box ist ein ZWISCHENZUSTAND für Verbrauchsmaterial, das gleich
       * wieder eingeräumt wird (`_lib/konstanten.ts`) — kein Platz für einen
       * Gegenstand, der geprüft werden muss.
       */
      if (istEntnahmebox(v.lagerortId)) return pruefFehler({ lagerortId: LAGERORT_FEHLER });

      const lagerort = db.select({ id: lagerorte.id }).from(lagerorte)
        .where(and(
          eq(lagerorte.id, v.lagerortId),
          eq(lagerorte.aktiv, true),
        ))
        .get();
      if (!lagerort) return pruefFehler({ lagerortId: LAGERORT_FEHLER });

      if (barcode) {
        pruefeBarcodeFrei(
          db,
          barcode,
          v.id ? { tabelle: "bzGeraet", id: v.id } : null,
        );
      }

      const felder = {
        name: v.name,
        barcode,
        ...(v.hiorgId !== undefined ? { hiorgId: orNull(v.hiorgId) } : {}),
        lagerortId: v.lagerortId,
        fachLabel: orNull(v.fachLabel),
        streifenLot: orNull(v.streifenLot),
        level1Label: orNull(v.level1Label),
        level1Min: orNull(v.level1Min),
        level1Max: orNull(v.level1Max),
        level2Label: orNull(v.level2Label),
        level2Min: orNull(v.level2Min),
        level2Max: orNull(v.level2Max),
      };

      if (v.id) {
        db.update(bzGeraete)
          .set(felder)
          .where(eq(bzGeraete.id, v.id))
          .run();
      } else {
        db.insert(bzGeraete).values({
          id,
          aktiv: true,
          createdAt: new Date(),
          ...felder,
        }).run();
      }
    } catch (e) {
      if (e instanceof Error && e.name === "BarcodeKollision") {
        return barcodeFehler();
      }
      return festerFehler("Das BZ-Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    lagerbuchAbgleichen(); // IDA-559: die Gerätewartung zieht Name, Ort, Fach und Ausmustern sofort nach; wirft nie.
    revalidate(id);
    return { ok: true, wert: { id } };
  });
}

export async function setGeraetAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = AktivSchema.safeParse(eingabe);
    if (!geparst.success) return festerFehler(SEITE_VERALTET);

    try {
      if (!bzGeraetExistiert(db, geparst.data.id)) {
        return festerFehler(BZ_GERAET_FEHLER);
      }

      db.update(bzGeraete)
        .set({ aktiv: geparst.data.aktiv })
        .where(eq(bzGeraete.id, geparst.data.id))
        .run();
    } catch {
      return festerFehler("Der Status des BZ-Geräts konnte nicht geändert werden. Versuch es bitte noch einmal.");
    }

    lagerbuchAbgleichen();
    revalidate(geparst.data.id);
    return { ok: true };
  });
}

export async function geraetZuBarcode(
  rohwert: string,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string } | null>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string } | null>> => {

    try {
      const barcode = normalisiereBarcode(rohwert);
      if (!barcode) return { ok: true, wert: null };
      return { ok: true, wert: bzGeraetByBarcode(db, barcode) };
    } catch {
      return festerFehler("Das BZ-Gerät konnte nicht gesucht werden. Versuch es bitte noch einmal.");
    }
  });
}

/**
 * Schreibt genau eine append-only Kontrollzeile. `bewerteKontrolle` liefert die
 * drei Bewertungswerte; der rohe Snapshot friert die sieben Referenzfelder in
 * der vertraglichen Reihenfolge ein.
 */
export async function kontrolleErfassen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string; bestanden: boolean }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ id: string; bestanden: boolean }>> => {

    const geparst = KontrolleSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;

    // IDA-358: eine schon gespeicherte Sendung antwortet mit damals, statt eine
    // zweite Kontrolle anzulegen (die Tabelle ist append-only).
    if (v.sendungId) {
      const frueher = db.select({ id: bzKontrollen.id, geraetId: bzKontrollen.geraetId, bestanden: bzKontrollen.bestanden })
        .from(bzKontrollen).where(eq(bzKontrollen.id, v.sendungId)).get();
      if (frueher) {
        if (frueher.geraetId !== v.geraetId) return festerFehler("Diese Kontrolle gehört zu einem anderen Gerät.");
        return { ok: true, wert: { id: frueher.id, bestanden: frueher.bestanden } };
      }
    }

    let id: string;
    let bestanden: boolean;
    try {
      const geraet = db.select().from(bzGeraete)
        .where(eq(bzGeraete.id, v.geraetId))
        .get();
      if (!geraet) return festerFehler("Dieses Gerät gibt es nicht mehr. Lade die Seite neu.");

      const level1Wert = v.level1Wert ?? null;
      const level2Wert = v.level2Wert ?? null;

      /**
       * IDA-379: DIE PFLICHTWERTE, AUCH HIER UND NICHT NUR IM FORMULAR. Ein
       * leer abgeschicktes Formular wurde vorher als „NICHT bestanden"
       * gespeichert — eine append-only Zeile, die niemand mehr loswurde. Was
       * Pflicht ist, haengt an den Referenzbereichen des Geraets und steht
       * deshalb nach dem Laden, nicht im Schema (`bzKontrollPflicht`).
       */
      const fehlend = fehlendeKontrollwerte(bzKontrollPflicht(geraet), {
        level1Wert,
        level2Wert,
        kompresseVerfall: v.kompresseVerfall ?? null,
      });
      if (Object.keys(fehlend).length > 0) {
        return {
          ok: false,
          fehler: pruefSatz(fehlend),
          feldFehler: fehlend,
        };
      }
      const bewertung = bewerteKontrolle({
        level1Wert,
        level1Min: geraet.level1Min,
        level1Max: geraet.level1Max,
        level2Wert,
        level2Min: geraet.level2Min,
        level2Max: geraet.level2Max,
      });

      const refSnapshot = JSON.stringify({
        streifenLot: geraet.streifenLot,
        level1Label: geraet.level1Label,
        level1Min: geraet.level1Min,
        level1Max: geraet.level1Max,
        level2Label: geraet.level2Label,
        level2Min: geraet.level2Min,
        level2Max: geraet.level2Max,
      });

      /**
       * DRK-311: Beachtung VERLANGT einen Satz, und der Satz ist der Kommentar.
       *
       * ⚠️ DIE PRUEFUNG STEHT HIER UND NICHT IM SCHEMA, weil sie ZWEI Felder
       * verbindet — `z.object` prueft jedes fuer sich, und ein `superRefine`
       * darueber landete im Fehlerpfad ohne Feldbezug. So zeigt das Formular
       * den Satz an der Stelle, an der er zu beheben ist.
       *
       * Ohne diesen Riegel entstuende genau der Zustand, den das Ticket
       * ausschliesst: ein gelber Status ohne verstaendlichen Hinweis.
       */
      const beachtungsHinweis = orNull(v.kommentar);
      if (v.beachtung && beachtungsHinweis === null) {
        return {
          ok: false,
          fehler: BEACHTUNG_OHNE_TEXT,
          feldFehler: { kommentar: BEACHTUNG_OHNE_TEXT },
        };
      }
      /**
       * ⚠️ UND DIE LAENGE, AUS DEMSELBEN GRUND. `KontrolleSchema.kommentar`
       * deckelt nicht — als Nachweisfeld soll es das auch nicht. Hier wird der
       * Kommentar aber zum Geraetezustand, und `beachtungSetzen` nimmt oberhalb
       * dieser Grenze nichts mehr an: ohne diese Zeile entstuende ein Hinweis,
       * den das Geraeteblatt nicht mehr speichern kann, ohne ihn zu kuerzen.
       *
       * ⚠️ DIE KONTROLLE WIRD GAR NICHT ERST GESCHRIEBEN. `bz_kontrollen` ist
       * append-only — eine Zeile, deren Beachtung scheitert, bliebe fuer immer
       * als halber Vorgang stehen.
       */
      if (v.beachtung && beachtungsHinweis !== null
          && beachtungsHinweis.length > BEACHTUNG_HINWEIS_MAX) {
        return {
          ok: false,
          fehler: HINWEIS_ZU_LANG,
          feldFehler: { kommentar: HINWEIS_ZU_LANG },
        };
      }

      id = v.sendungId ?? newId();
      bestanden = bewertung.bestanden;
      const jetzt = new Date();
      /**
       * ⚠️ EINE TRANSAKTION UEBER BEIDE SCHREIBVORGAENGE. Die Kontrollzeile ist
       * append-only: waere sie geschrieben und das nachfolgende UPDATE des
       * Geraets schluege fehl, gaebe es einen Nachweis mit Bemerkung und kein
       * Geraet, das darauf zeigt — und zurueckgenommen werden koennte die Zeile
       * nie (0002).
       */
      db.transaction((tx) => {
        tx.insert(bzKontrollen).values({
          id,
          geraetId: geraet.id,
          ts: jetzt,
          quelleTyp: "oidc",
          quelleId: viewer.sub,
          level1Wert,
          level1ImBereich: bewertung.level1ImBereich,
          level2Wert,
          level2ImBereich: bewertung.level2ImBereich,
          kompresseVerfall: v.kompresseVerfall ?? null,
          sticks: v.sticks,
          lanzetten: v.lanzetten,
          batterieGewechselt: v.batterieGewechselt,
          kommentar: beachtungsHinweis,
          bestanden,
          refSnapshot,
        }).run();

        /**
         * ⚠️ NUR SETZEN, NIE AUFHEBEN. „Beachtung: nein" heisst hier „ich habe
         * nichts Neues zu melden" — nicht „das Vorherige hat sich erledigt".
         * Eine turnusmaessige Kontrolle wuerde sonst still den Hinweis
         * loeschen, den jemand anders letzte Woche gesetzt hat, und niemand
         * merkte es: die Liste waere danach einfach wieder unauffaellig.
         * Aufgehoben wird ausdruecklich, am Geraet (`beachtungSetzen`).
         */
        if (!v.beachtung) return;
        tx.update(bzGeraete)
          .set(beachtungsFelder(geraet, beachtungsHinweis, jetzt))
          .where(eq(bzGeraete.id, geraet.id))
          .run();
      });
      /*
       * ⚠️ NACH der Transaktion, nicht darin: `auditEvent` schluckt seine
       * eigenen Fehler (`core/audit/server.ts`), aber ein Schreibvorgang
       * innerhalb der offenen Transaktion haette an ihrer Rolle teilgenommen —
       * ein Rollback nahm das Protokoll mit, und ein Protokoll, das mit der
       * Sache verschwindet, die es bezeugen soll, ist keins.
       */
      // ⚠️ AUCH HIER NUR BEI EINER ECHTEN AENDERUNG: wer „ja" waehlt und
      // denselben Satz noch einmal schreibt, hat nichts geaendert.
      if (v.beachtung) {
        protokolliereBeachtung(geraet.id, bzBeachtung(geraet).hinweis, beachtungsHinweis);
      }
    } catch {
      return festerFehler("Die Kontrolle konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    revalidate(v.geraetId);
    return { ok: true, wert: { id, bestanden } };
  });
}

/**
 * IDA-379 — EINE KONTROLLE STORNIEREN.
 *
 * ⚠️ KEIN LOESCHEN: `bz_kontrollen` ist append-only (0002). Der Storno setzt
 * einmalig `storniertAt`/`storniertVon`; alles andere an der Zeile bleibt, und
 * der Riegel aus 0025 laesst genau dieses eine Update zu. Danach zaehlt die
 * Zeile nirgends mehr (Faelligkeit, letzte Kontrolle, Akku), steht aber
 * weiter im Logbuch. Das Protokoll fuehrt der UPDATE-Trigger (0025).
 *
 * Ein zweiter Storno derselben Zeile ist ein fester Fehler, kein stilles Ok:
 * zwei Personen auf demselben veralteten Stand sollen sehen, dass schon
 * jemand anders storniert hat.
 */
export async function kontrolleStornieren(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = StornoSchema.safeParse(eingabe);
    if (!geparst.success) return festerFehler(SEITE_VERALTET);

    let geraetId: string;
    try {
      const kontrolle = db.select({
        geraetId: bzKontrollen.geraetId,
        storniertAt: bzKontrollen.storniertAt,
      }).from(bzKontrollen)
        .where(eq(bzKontrollen.id, geparst.data.kontrolleId))
        .get();
      if (!kontrolle) return festerFehler("Diese Kontrolle gibt es nicht mehr. Lade die Seite neu.");
      if (kontrolle.storniertAt !== null) return festerFehler("Diese Kontrolle ist schon storniert. Lade die Seite neu.");
      geraetId = kontrolle.geraetId;

      db.update(bzKontrollen)
        .set({ storniertAt: new Date(), storniertVon: viewer.sub })
        .where(and(
          eq(bzKontrollen.id, geparst.data.kontrolleId),
          isNull(bzKontrollen.storniertAt),
        ))
        .run();
    } catch {
      return festerFehler("Die Kontrolle konnte nicht storniert werden. Versuch es bitte noch einmal.");
    }

    revalidate(geraetId);
    return { ok: true };
  });
}

/**
 * DIE BEACHTUNG SETZEN, UMFORMULIEREN ODER AUFHEBEN — DRK-311.
 *
 * ⚠️ EIN LEERER `hinweis` IST DAS AUFHEBEN. Damit gibt es genau einen Weg
 * zurueck, und er liegt am Geraet: `bz_kontrollen` ist append-only (0002), ein
 * Hinweis dort waere nur noch loszuwerden, indem jemand eine Kontrolle erfindet,
 * die nie stattgefunden hat.
 *
 * ⚠️ DIE HERKUNFT STEHT NICHT IN DIESER TABELLE, UND DAS IST ABSICHT. Wer wann
 * gesetzt oder aufgehoben hat, traegt der UPDATE-Trigger ins Zugriffsprotokoll
 * (0011) — zwei eigene Spalten daneben waeren eine zweite, schlechtere Wahrheit
 * ueber denselben Vorgang.
 */
export async function beachtungSetzen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ erforderlich: boolean }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ erforderlich: boolean }>> => {

    const geparst = BeachtungSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;
    const hinweis = orNull(v.hinweis);

    try {
      const geraet = db.select().from(bzGeraete)
        .where(eq(bzGeraete.id, v.geraetId))
        .get();
      if (!geraet) return festerFehler(BZ_GERAET_FEHLER);

      db.update(bzGeraete)
        .set(beachtungsFelder(geraet, hinweis, new Date()))
        .where(eq(bzGeraete.id, geraet.id))
        .run();
      // ⚠️ DER STAND VOR DEM SCHREIBEN, getrimmt wie der neue Wert — sonst
      // verglichen sich „Display flackert" und " Display flackert " als
      // verschieden und ergaeben ein Ereignis ohne Aenderung.
      protokolliereBeachtung(geraet.id, bzBeachtung(geraet).hinweis, hinweis);
    } catch {
      return festerFehler("Die Beachtung konnte nicht gespeichert werden. Versuch es bitte noch einmal.");
    }

    revalidate(v.geraetId);
    return { ok: true, wert: { erforderlich: hinweis !== null } };
  });
}
