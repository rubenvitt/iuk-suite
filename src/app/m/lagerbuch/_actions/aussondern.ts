"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { artikel, buchungen, chargen, newId } from "../_db/schema";
import { revalidiereBestand } from "../_lib/revalidierung";
import { zodFehler, type ActionErgebnis } from "../_lib/actionErgebnis";
import { lagerOrte } from "../_lib/lesepfade/orte";
import { lagerAus } from "../_lib/lesepfade/lager";
import { HANDLAGER_ID, LAGER_IDS } from "../_lib/konstanten";
import { verfallSchwellen, verfallStatus, type VerfallSchwellen } from "../_lib/domain/verfall";
import type { Tx } from "../_lib/schreibpfade/abbuchung";
import { AUSSONDERN_PRAEFIX, istGegenbuchung } from "../_lib/vorgang";
import { gegenzeilenId, schonGegengebucht } from "../_lib/schreibpfade/gegenbuchung";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { pruefSatz, SEITE_VERALTET } from "@/core/formular/fehler";

/**
 * DIE AUSSONDERUNG EINER CHARGE IM HANDLAGER — die Buchung hinter
 * `aussondern` (eine Charge) und `aussondernSammel` (IDA-238, mehrere).
 *
 * ⚠️ BEIDE ACTIONS BUCHEN UEBER DIESE EINE FUNKTION. Die Pruefungen
 * (abgelaufen? Ort im Handlager? Saldo > 0?) stehen mit ihren Befunden hier;
 * eine zweite Fassung fuer die Sammelaktion liefe mit der ersten auseinander —
 * und zwar genau in den Datenzustaenden, die niemand herstellt, um sie
 * anzusehen.
 *
 * ⚠️ SIE STEHT IN DIESER DATEI UND NICHT UNTER `_lib/schreibpfade/`: die
 * Quelltext-Waechter in `_lib/revalidierung.test.ts` und `_lib/vorgang.test.ts`
 * erkennen einen Bestandsschreiber an seiner Action-Datei. Ausgelagert fiele
 * `aussondern.ts` aus beiden Pruefungen heraus.
 *
 * ⚠️ JE CHARGE UND ORT EINE EIGENE BUCHUNG, auch in der Sammelaktion. Das
 * Journal ist append-only; eine Sammelbuchung ueber mehrere Chargen gaebe es
 * dort nicht zu lesen und spaeter nicht zu belegen.
 */

/** Warum eine Charge NICHT ausgesondert wurde — die Actions machen daraus Saetze. */
type AussonderungsGrund =
  | "charge_fehlt"
  | "nicht_abgelaufen"
  | "fremder_ort"
  | "kein_rest"
  | "kein_rest_am_ort";

/**
 * Das Ergebnis der Sammelaktion. NICHT exportiert: eine "use server"-Datei
 * exportiert nur Actions (`_lib/actionErgebnis.ts`); die Insel liest den Typ
 * aus dem Rueckgabewert von `aussondernSammel`.
 */
type SammelAussonderung = {
  /** Die geschriebenen Buchungen, für „Rückgängig" (IDA-538). */
  buchungIds: string[];
  /** Die Chargen, fuer die mindestens eine Buchung geschrieben wurde. */
  ausgesondert: string[];
  uebersprungen: { chargeId: string; grund: string }[];
};

type Aussonderung =
  | { ok: true; ids: string[] }
  | { ok: false; grund: AussonderungsGrund };

/**
 * Bucht den positiven Rest einer abgelaufenen Charge als Aussonderung aus.
 *
 * `nurOrte: null` heisst „alle Orte des Lagers" (die ausdrueckliche Wahl
 * „Alles"), sonst genau diese Orte. Jeder genannte Ort muss zu diesem Lager
 * gehoeren — sonst wird NICHTS gebucht, auch an den uebrigen nicht.
 *
 * `kommentar` bekommt die gelesene Charge, damit die Sammelaktion den Text aus
 * der Datenbank bauen kann statt ihn vom Client zu glauben.
 */
function sondereChargeAus(
  tx: Tx,
  args: {
    chargeId: string;
    nurOrte: readonly string[] | null;
    bereich: readonly string[];
    kommentar: (charge: typeof chargen.$inferSelect) => string;
    quelleId: string;
    jetzt: Date;
    schwellen: VerfallSchwellen;
  },
): Aussonderung {
  const charge = tx.select().from(chargen).where(eq(chargen.id, args.chargeId)).get();
  if (!charge) return { ok: false, grund: "charge_fehlt" };

  if (!verfallStatus(charge.verfall, args.schwellen, args.jetzt).abgelaufen) {
    return { ok: false, grund: "nicht_abgelaufen" };
  }

  // DRK-339 — die Probe VOR der Abfrage, damit ein fremder Ort gar nicht erst
  // in ein Prädikat gerät. Ein Fahrzeug fällt hier heraus, ein stillgelegter
  // Schrank NICHT: `handlagerOrte` führt ihn weiter, und ein stillgelegter
  // Schrank ist genau der, den man ausräumt.
  if (args.nurOrte && args.nurOrte.some((ort) => !args.bereich.includes(ort))) {
    return { ok: false, grund: "fremder_ort" };
  }

  // DRK-297 — der Rest je ORT, nicht als eine Summe über den Bereich.
  // EINE Abfrage, `GROUP BY lagerort_id`, mit Bereichs-Prädikat.
  const jeOrt = tx
    .select({
      lagerortId: buchungen.lagerortId,
      summe: sql<number>`sum(${buchungen.menge})`,
    })
    .from(buchungen)
    .where(and(
      eq(buchungen.chargeId, charge.id),
      inArray(buchungen.lagerortId, [...args.bereich]),
    ))
    .groupBy(buchungen.lagerortId)
    .all();

  // ⚠️ EIN ORT MIT SALDO <= 0 IST KEIN ZIEL, UND ZWAR SCHON HIER. Eine
  // Buchung über 0 stünde im Journal und sagte nichts; eine über eine
  // negative Zahl drehte das Vorzeichen um und schriebe Bestand ZU.
  //
  // ⚠️ GEZAEHLT WIRD, WAS GEBUCHT WIRD — NICHT DER VORZEICHENBEHAFTETE
  // GESAMTSALDO (Codex-Befund zu PR #173, nachgerechnet). Ein Ort DARF im
  // Minus stehen: das Journal ist append-only, und die Fassung VOR DRK-297
  // buchte den ganzen Rest auf die Wurzel, auch wenn er in den Schränken lag.
  // Liegen dann +5 in Schrank 1 und −6 an der Wurzel, ist die Summe −1; über
  // die SUMME geprüft, wiese diese Aktion ab, während die Verfallsliste
  // daneben „Schrank 1: 5 Stk." zeigt — die fünf Stück wären nicht mehr
  // auszusondern. Beide Seiten zählen deshalb dieselben Zeilen:
  // `restJeChargeJeOrt` in der Anzeige, `ziele` hier.
  const nurOrte = args.nurOrte;
  const ziele = (nurOrte ? jeOrt.filter((z) => nurOrte.includes(z.lagerortId)) : jeOrt)
    .filter((z) => z.summe > 0);

  if (ziele.length === 0) {
    return { ok: false, grund: nurOrte ? "kein_rest_am_ort" : "kein_rest" };
  }

  const kommentar = args.kommentar(charge);
  const ids: string[] = [];
  for (const zeile of ziele) {
    const id = newId();
    ids.push(id);
    tx.insert(buchungen).values({
      id, ts: args.jetzt, typ: "korrektur", artikelId: charge.artikelId,
      chargeId: charge.id, lagerortId: zeile.lagerortId, menge: -zeile.summe,
      quelleTyp: "oidc", quelleId: args.quelleId,
      referenz: `${AUSSONDERN_PRAEFIX}${zeile.lagerortId}`, kommentar,
    }).run();
  }
  return { ok: true, ids };
}

/** IDA-454 — `{lager}` in den Saetzen unten ist der Name des Lagers der Sicht. */
const mitLager = (satz: string, lager: string) => satz.replace("{lager}", lager);
const lagerName = (db: Parameters<typeof lagerAus>[0], id: (typeof LAGER_IDS)[number]) =>
  lagerAus(db, id)?.name ?? id;

/** Die Saetze des Einzelknopfs — wortgleich mit der Fassung vor IDA-238. */
const EINZEL_GRUND: Record<AussonderungsGrund, string> = {
  charge_fehlt: "Diese Charge gibt es nicht mehr. Lade die Seite neu.",
  nicht_abgelaufen: "Nur abgelaufene Chargen können ausgesondert werden.",
  fremder_ort: "Dieser Ort gehört nicht zum {lager}.",
  kein_rest: "Charge hat keinen Restbestand im {lager}.",
  kein_rest_am_ort: "An diesem Ort liegt nichts mehr von dieser Charge.",
};

const AussondernSchema = z.object({
  chargeId: z.string().min(1),
  /**
   * DRK-339 — EIN Ort des Handlagers statt aller. Fehlt das Feld, bleibt es
   * bei „alles raus", dem Verhalten seit jeher.
   *
   * ⚠️ DER CLIENT SCHICKT EINEN ORT, NIE EINE MENGE. Die Zeile auf dem Schirm
   * nennt einen Rest, den sie beim RENDERN gesehen hat; bis zum Bestaetigen
   * kann eine andere Sitzung gebucht haben. Wer die Menge mitschickte, buchte
   * gegen einen veralteten Stand — mal zu viel (Saldo ins Minus, in einem
   * Journal ohne UPDATE und ohne DELETE), mal zu wenig, und beides still. Was
   * tatsaechlich am Ort liegt, rechnet die Transaktion unten aus.
   *
   * ⚠️ UND ER WIRD GEGEN DEN BEREICH GEPRUEFT, NICHT GEGLAUBT. Ohne die Probe
   * unten waere das hier die weiche Tuer neben `aussondernVomLagerort`: eine
   * Fahrzeug-ID im Feld, und der Fahrzeugbestand flöge aus — vorbei an der
   * Soll-Pruefung, die jener Weg genau dafuer fuehrt.
   */
  lagerortId: z.string().min(1).nullish(),
  /** IDA-454 — das Lager der Verfall-Sicht; ohne Angabe der Handlager wie bisher. */
  lagerId: z.enum(LAGER_IDS).default(HANDLAGER_ID),
  kommentar: z.string().trim().min(1, "Der Kommentar fehlt."),
});

/**
 * Bucht den positiven Rest einer abgelaufenen Charge im Handlager als
 * Korrektur aus — an allen Orten des Bereichs oder, mit `lagerortId`, an genau
 * einem davon (DRK-339). Bestand derselben Charge in Fahrzeugen bleibt
 * unberührt.
 *
 * ⚠️ DIE REFERENZ IST DIE KENNZEICHNUNG, NICHT DER KOMMENTAR (DRK-344). Der
 * Kommentar ist Freitext — der Grund, den jemand eingetippt hat; er trägt die
 * Begründung, nicht die Einordnung. Erst das Präfix `aussondern:` macht die
 * Entsorgung abgelaufenen Materials von einer Zählkorrektur unterscheidbar,
 * und genau das ist der Vorgang, den man im Nachhinein belegen können muss.
 *
 * ⚠️ VORHER GESCHRIEBENE ZEILEN TRAGEN `referenz: null` und bleiben im Journal
 * „Korrektur". Das Journal ist append-only; sie nachträglich zu kennzeichnen
 * hieße, es umzuschreiben.
 */
export async function aussondern(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ buchungIds: string[] }>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<{ buchungIds: string[] }>> => {

    const geparst = AussondernSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return {
        ok: false,
        fehler: pruefSatz(feldFehler),
        ...(feldFehler ? { feldFehler } : {}),
      };
    }
    const v = geparst.data;

    let ausgang: Aussonderung;
    try {
      const schwellen = verfallSchwellen();
      const jetzt = new Date();
      // DRK-339 — die Wahl schraenkt die Orte ein, sie ersetzt die Abfrage
      // nicht: gebucht wird weiterhin der Saldo, den die Transaktion sieht.
      // Die Pruefungen und ihre Befunde stehen im Schreibpfad
      // (`_lib/schreibpfade/aussonderung.ts`), den die Sammelaktion teilt.
      ausgang = db.transaction((tx) => sondereChargeAus(tx, {
        chargeId: v.chargeId,
        nurOrte: v.lagerortId ? [v.lagerortId] : null,
        bereich: lagerOrte(tx, v.lagerId),
        kommentar: () => v.kommentar,
        quelleId: viewer.sub,
        jetzt,
        schwellen,
      }));
    } catch {
      return { ok: false, fehler: "Das Aussondern hat nicht geklappt. Versuch es bitte noch einmal." };
    }

    if (!ausgang.ok) {
      return { ok: false, fehler: mitLager(EINZEL_GRUND[ausgang.grund], lagerName(db, v.lagerId)) };
    }

    /*
     * ⚠️ HIER STANDEN BIS DRK-374 DREI PFADE, und `verwaltung/journal` war
     * keiner davon — obwohl das Aussondern je Ort EINE Korrekturbuchung
     * schreibt, die genau dort steht. Dieselbe Luecke hatte `verwaltung/
     * lagerorte`, dessen Postenzaehlung aus eben diesen Zeilen kommt.
     */
    revalidiereBestand();
    return { ok: true, wert: { buchungIds: ausgang.ids } };
  });
}

/**
 * Obergrenze einer Sammelanfrage. Weit ueber jeder Verfallsliste; die Zahl
 * deckelt nur, was keine Oberflaeche je schickt.
 */
const SAMMEL_MAX_CHARGEN = 500;

const SammelSchema = z.object({
  /** IDA-454 — wie beim Einzelknopf: das Lager der Sicht, ohne Angabe der Handlager. */
  lagerId: z.enum(LAGER_IDS).default(HANDLAGER_ID),
  chargen: z
    .array(z.object({
      chargeId: z.string().min(1),
      /**
       * DIE ORTE, DIE AUF DEM SCHIRM STANDEN — nie eine Menge, und nie „alles".
       * Dieselbe Regel wie beim Einzelknopf (Codex-Befund zu PR #173, P1):
       * legt eine andere Sitzung zwischen Rendern und Bestaetigen Bestand
       * derselben Charge in einen ZWEITEN Schrank, bleibt der stehen, denn die
       * Rueckfrage hat ihn nicht genannt.
       */
      lagerortIds: z.array(z.string().min(1)).min(1).max(100),
    }))
    .min(1, "Bitte mindestens eine Charge auswählen.")
    .max(SAMMEL_MAX_CHARGEN, "Das sind zu viele Chargen auf einmal. Wähl weniger aus."),
});

/**
 * Warum eine Charge der Sammelaktion stehen blieb — als Nachsatz zu ihrem
 * Namen („L42 · Kompressen (bereits ausgesondert)"), nicht als ganzer Satz.
 */
const SAMMEL_GRUND: Record<AussonderungsGrund, string> = {
  charge_fehlt: "nicht gefunden",
  nicht_abgelaufen: "nicht abgelaufen",
  fremder_ort: "Ort gehört nicht zum {lager}",
  kein_rest: "bereits ausgesondert",
  kein_rest_am_ort: "bereits ausgesondert",
};

/**
 * IDA-238 — MEHRERE ABGELAUFENE CHARGEN IN EINER ANFRAGE AUSSONDERN.
 *
 * ⚠️ JE CHARGE (UND ORT) EINE EIGENE BUCHUNG, ueber denselben Schreibpfad wie
 * der Einzelknopf. Das Journal ist append-only und liest sich je Charge; eine
 * Sammelbuchung waere dort nicht zu belegen.
 *
 * ⚠️ EINE CHARGE, DIE NICHT MEHR GEHT, HAELT DIE ANDEREN NICHT AUF. Der
 * Regelfall dafuer ist harmlos: eine zweite Sitzung hat sie in der
 * Zwischenzeit schon ausgesondert. Wer zehn Chargen aus einer Kiste nimmt,
 * will danach zehn Chargen los sein — alle zehn abzuweisen, weil eine schon
 * weg ist, waere ein Durchgang mehr ohne Gewinn. Die uebersprungenen kommen
 * mit Grund zurueck, und die Insel nennt sie.
 *
 * ⚠️ DENNOCH EINE TRANSAKTION. Gelesen und gebucht wird gegen EINEN Stand;
 * ein Wurf mittendrin (Datenbankfehler) nimmt alle Buchungen zurueck, statt
 * eine halbe Auswahl stehen zu lassen.
 *
 * Der Kommentar entsteht hier aus Charge und Artikel, wortgleich mit dem des
 * Einzelknopfs — der Client schickt keinen Freitext mit.
 */
export async function aussondernSammel(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<SammelAussonderung>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<SammelAussonderung>> => {

    const geparst = SammelSchema.safeParse(eingabe);
    if (!geparst.success) {
      // Die beiden Saetze an der Liste selbst (leer, zu lang) sind fuer
      // Menschen; alles darunter ist ein kaputter Aufruf.
      const erste = geparst.error.issues[0];
      const anDerListe = erste?.path.length === 1
        && (erste.code === "too_small" || erste.code === "too_big");
      return { ok: false, fehler: anDerListe ? erste.message : SEITE_VERALTET };
    }

    // Doppelt genannte Chargen einmal buchen — die erste Nennung gilt.
    const auftraege = [
      ...new Map(geparst.data.chargen.map((c) => [c.chargeId, c] as const)).values(),
    ];

    let wert: SammelAussonderung;
    try {
      const schwellen = verfallSchwellen();
      const jetzt = new Date();
      wert = db.transaction((tx): SammelAussonderung => {
        const bereich = lagerOrte(tx, geparst.data.lagerId);
        const lager = lagerName(tx, geparst.data.lagerId);
        const ergebnis: SammelAussonderung = { buchungIds: [], ausgesondert: [], uebersprungen: [] };
        for (const auftrag of auftraege) {
          const ausgang = sondereChargeAus(tx, {
            chargeId: auftrag.chargeId,
            nurOrte: auftrag.lagerortIds,
            bereich,
            kommentar: (charge) => {
              const name = tx.select({ name: artikel.name }).from(artikel)
                .where(eq(artikel.id, charge.artikelId)).get()?.name ?? charge.artikelId;
              return `Verfallskontrolle — ${charge.chargenNr} · ${name} ausgesondert`;
            },
            quelleId: viewer.sub,
            jetzt,
            schwellen,
          });
          if (ausgang.ok) { ergebnis.ausgesondert.push(auftrag.chargeId); ergebnis.buchungIds.push(...ausgang.ids); }
          else {
            ergebnis.uebersprungen.push({
              chargeId: auftrag.chargeId,
              grund: mitLager(SAMMEL_GRUND[ausgang.grund], lager),
            });
          }
        }
        return ergebnis;
      });
    } catch {
      return { ok: false, fehler: "Das Aussondern hat nicht geklappt. Versuch es bitte noch einmal." };
    }

    // Dieselben Flaechen wie der Einzelknopf (DRK-374); ohne Buchung hat sich
    // nichts geaendert, was eine neu gerechnete Seite zeigen koennte.
    if (wert.ausgesondert.length > 0) revalidiereBestand();
    return { ok: true, wert };
  });
}

const ZuruecknehmenSchema = z.object({ buchungIds: z.array(z.string().min(1).max(64)).min(1).max(5000) });

/**
 * IDA-538 — DER RÜCKWEG DES AUSSONDERNS. Jede genannte Buchung bekommt ihre Gegenzeile, gelöscht wird
 * nichts. Nur Aussonderungen, nur einmal: `gegenzeilenId` ist je Original fest, ein zweiter Tipp
 * findet sie vor. Ganz oder gar nicht, damit „Rückgängig" nicht die Hälfte zurückholt.
 */
export async function aussondernZuruecknehmen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis> => {
    const geparst = ZuruecknehmenSchema.safeParse(eingabe);
    if (!geparst.success) return { ok: false, fehler: SEITE_VERALTET };
    const ids = [...new Set(geparst.data.buchungIds)];
    let fehler: string | null;
    try {
      fehler = db.transaction((tx): string | null => {
        const zeilen = ids.map((id) => tx.select().from(buchungen).where(eq(buchungen.id, id)).get());
        const gueltig = zeilen.filter((b) => b !== undefined
          && (b.referenz ?? "").startsWith(AUSSONDERN_PRAEFIX) && b.menge < 0 && !istGegenbuchung(b));
        if (gueltig.length !== ids.length) return SEITE_VERALTET;
        if (gueltig.some((b) => schonGegengebucht(tx, [b!]))) return "Das ist schon zurückgenommen.";
        const ts = new Date();
        for (const b of gueltig) {
          tx.insert(buchungen).values({
            id: gegenzeilenId(b!.id), ts, typ: b!.typ, artikelId: b!.artikelId, chargeId: b!.chargeId,
            lagerortId: b!.lagerortId, menge: -b!.menge, quelleTyp: "oidc", quelleId: viewer.sub,
            referenz: gegenzeilenId(b!.id), kommentar: null,
          }).run();
        }
        return null;
      });
    } catch {
      return { ok: false, fehler: "Das hat nicht geklappt. Versuch es bitte noch einmal." };
    }
    if (fehler) return { ok: false, fehler };
    revalidiereBestand();
    return { ok: true };
  });
}
