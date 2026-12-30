/**
 * DIE FÄLLIGKEITEN DES LAGERBUCHS FÜR „WAS STEHT AN" IM PORTAL (IDA-297). Das Portal liest weder diese
 * Datenbank noch ihr Schema, sondern nur, was hier herausgegeben wird — dasselbe Muster wie
 * `fahrzeugbestand.ts`.
 *
 * ⚠️ HIER WIRD NICHTS NEU GERECHNET. Jede Quelle ist der Lesepfad, den die Verwaltungsseite derselben
 * Sache schon benutzt (`verfallListe`/`lagerortVerfallListe` → Verfall, `o2FlaschenUebersicht` →
 * Sauerstoff, `bzGeraeteUebersicht` → Blutzucker). Eine zweite Rechnung liefe auseinander, und dann
 * meldete der Push etwas, das die Seite im Modul nicht zeigt — oder umgekehrt.
 *
 * Was herausgegeben wird:
 *   * Verfall im Handlager (Chargen) und in Fahrzeugen/Taschen/Entnahmebox (gemeldete Verfälle), beide
 *     nur mit nicht grüner Ampel: abgelaufen → überfällig, Verfallsmonat endet heute → fällig (IDA-402),
 *     rot/gelb → bald.
 *   * Sauerstoffflaschen, deren letzte Messung die Wechselgrenze erreicht → überfällig. Eine Flasche
 *     ohne Messung ist keine Frist und bleibt draußen; die Verwaltung zeigt sie als „keine Messung".
 *   * BZ-Geräte, deren Kontrolle überfällig ist oder nie stattfand → überfällig; heute fällig → fällig;
 *     im Warnfenster → bald.
 *     Die Frist läuft nur von einer bestandenen, nicht stornierten Kontrolle (IDA-379).
 *   * Geräte (IDA-462): MTK eines Medizingeräts bzw. Ablaufdatum eines Objekts, Rechnung und Warnfenster
 *     wie die Geräteliste (`geraeteUebersicht`): vorbei → überfällig, heute → fällig, im Warnfenster →
 *     bald. Ohne Datum keine Frist (die Geräteliste zeigt es grau), an ausgemusterter Einheit auch nicht.
 *   * Plomben, die angelegt, aber nicht gesetzt oder offen gemeldet sind → bald.
 *   * Gemeldete Mängel, die noch offen sind → überfällig (IDA-298). Neue Mängel gehen außerdem sofort
 *     als Push hinaus (`lagerbuchSofortmeldungen`), nicht erst am Montag.
 * Ausgemusterte Flaschen, Geräte und Einheiten (`aktiv = false`) zählen nicht.
 */
import { and, eq, isNull } from "drizzle-orm";
import { adminGroupsFor } from "@/core/groups";
import { getModule } from "@/core/registry";
import { tageDativ, type Faelligkeit, type Sofortmeldung } from "@/core/faelligkeiten";
import { getDb } from "../_db/client";
import { offeneMaengel, ungemeldeteMaengel, vermerkeGemeldet, type MangelZeile } from "./maengel/daten";
import { lagerorte, plomben } from "../_db/schema";
import { bzGeraeteUebersicht } from "./lesepfade/bz";
import { geraeteUebersicht } from "./lesepfade/geraete";
import { o2FlaschenUebersicht } from "./lesepfade/o2";
import { lagerortVerfallListe, verfallListe } from "./lesepfade/verfall";
import type { Leser } from "./lesepfade/bestand";
import { HANDLAGER_ID, istOhneVerfall } from "./konstanten";
import { lagerListe } from "./lesepfade/lager";
import { heuteIso, monatsEnde } from "./zeit";
import { offenerGateAlarm, vermerkeGateAlarm } from "./gateAlarm";
import { verwaltungDetailPfad } from "./verwaltungPfad";

/**
 * Die Arten, die diese Datei herausgibt — die Auswahl im Portal („Was soll aufs Telefon?") bietet genau
 * diese an, auch wenn gerade nichts davon fällig ist. Eine neue Art gehört hier dazu, sonst lässt sie
 * sich nicht abwählen.
 */
export const LAGERBUCH_FAELLIGKEITS_ARTEN = ["Verfall", "Sauerstoff", "BZ-Kontrolle", "Gerät", "Plombe", "Mangel", "Zugangscodes"] as const;
/** Der Typ hält `art` an der Liste oben fest: eine Art außerhalb davon bricht `pnpm typecheck`. */
type LagerbuchFaelligkeit = Faelligkeit & { art: (typeof LAGERBUCH_FAELLIGKEITS_ARTEN)[number] };

/**
 * Darf diese Person die Fälligkeiten des Lagerbuchs sehen? Dasselbe Prädikat wie
 * `istLagerbuchAdmin` (`_lib/zugang.ts`): die Admin-Gruppen des Moduls, OHNE den Suite-Admin-
 * Kurzschluss von `isModuleAdmin` — wer hier etwas sieht, muss den Link dahinter auch öffnen dürfen
 * (`docs/design/README.md`, „führt kein Weg dorthin, wo die aufrufende Person nicht hindarf?").
 */
export function darfLagerbuchFaelligkeitenSehen(groups: readonly string[] | null | undefined): boolean {
  if (!groups) return false;
  const erlaubt = adminGroupsFor(getModule("lagerbuch"));
  return groups.some((g) => erlaubt.includes(g));
}

export function lagerbuchFaelligkeiten(jetzt: Date, db: Leser = getDb()): Faelligkeit[] {
  return [
    ...verfall(db, jetzt),
    ...sauerstoff(db),
    ...blutzucker(db, jetzt),
    ...geraeteFristen(db, jetzt),
    ...offenePlomben(db),
    ...maengel(db),
  ];
}

const MAENGEL_PFAD = "/verwaltung/maengel";

/** Was im Push, auf der Seite und auf der Verwaltungsübersicht (`anstehend.ts`) statt des Freitexts steht. */
export function mangelKurz(m: MangelZeile): string {
  if (m.punkte.length === 0) return "siehe Beschreibung";
  return m.punkte.length === 1 ? m.punkte[0]! : `${m.punkte[0]} und ${m.punkte.length - 1} weitere`;
}

function maengel(db: Leser): Faelligkeit[] {
  return offeneMaengel(db).map((m): LagerbuchFaelligkeit => ({
    id: `mangel:${m.id}`,
    art: "Mangel",
    titel: mangelKurz(m),
    wo: m.ort,
    zustand: "gemeldet, offen",
    dringlichkeit: "ueberfaellig",
    sortierung: m.createdAt.toISOString(),
    pfad: MAENGEL_PFAD,
  }));
}

/** Neue Mängel und der Alarm zur Stundensperre (`gateAlarm.ts`) für den Sofort-Push — ohne Freitext und ohne Namen (`core/faelligkeiten.ts`). */
export function lagerbuchSofortmeldungen(seit: Date, db: Leser = getDb()): Sofortmeldung[] {
  const alarm = offenerGateAlarm(seit);
  const sperre: Sofortmeldung[] = alarm ? [{
    id: alarm.id,
    art: "Zugangscodes",
    titel: "Zugangscodes: viele falsche Eingaben",
    zeilen: ["Kurze Codes sind für eine Stunde gesperrt"],
    pfad: "/verwaltung/tokens",
  }] : [];
  return [...sperre, ...ungemeldeteMaengel(db, seit).map((m) => ({
    id: m.id,
    art: "Mangel",
    titel: `Mangel gemeldet: ${m.ort}`,
    zeilen: [
      ...(m.punkte.length > 0 ? m.punkte.map((p) => `• ${p}`) : ["Siehe Beschreibung im Lagerbuch"]),
      ...(m.fotos > 0 ? [m.fotos === 1 ? "1 Foto" : `${m.fotos} Fotos`] : []),
    ],
    pfad: MAENGEL_PFAD,
  }))];
}

export function vermerkeLagerbuchSofortmeldungen(ids: readonly string[], jetzt: Date, db: Leser = getDb()): void {
  vermerkeGateAlarm(ids);
  vermerkeGemeldet(db, ids, jetzt);
}

/**
 * Die Stufe einer Verfallszeile. Ein Verfall ist ein Monat und gilt bis zu dessen letztem Tag: an diesem Tag ist er
 * „fällig“ (Suite-Zone), vorher „bald“.
 */
function verfallStufe(e: { abgelaufen: boolean; verfall: string; text: string }, jetzt: Date): Pick<Faelligkeit, "dringlichkeit" | "zustand"> {
  if (e.abgelaufen) return { dringlichkeit: "ueberfaellig", zustand: e.text };
  if (!istOhneVerfall(e.verfall) && heuteIso(monatsEnde(e.verfall)) === heuteIso(jetzt)) {
    return { dringlichkeit: "faellig", zustand: "läuft heute ab" };
  }
  return { dringlichkeit: "bald", zustand: e.text };
}

function verfall(db: Leser, jetzt: Date): Faelligkeit[] {
  // IDA-454: je Lager; dieselbe Charge kann in beiden liegen, daher das Lager in Kennung und Pfad.
  const imLager = lagerListe(db).flatMap((lager) => verfallListe(db, jetzt, lager.id)
    .map((e): LagerbuchFaelligkeit => ({
      id: lager.id === HANDLAGER_ID ? `charge:${e.chargeId}` : `charge:${lager.id}:${e.chargeId}`,
      art: "Verfall",
      titel: e.chargenNr ? `${e.artikelName} · Charge ${e.chargenNr}` : e.artikelName,
      wo: lager.name,
      ...verfallStufe(e, jetzt),
      sortierung: e.verfall,
      pfad: lager.id === HANDLAGER_ID ? "/verwaltung/verfall" : `/verwaltung/verfall?lager=${lager.id}`,
    })));
  const aktiv = aktiveOrte(db);
  const gemeldet = lagerortVerfallListe(db, { nurWarnend: true }, jetzt)
    .filter((z) => aktiv.has(z.lagerortId))
    .map((z): LagerbuchFaelligkeit => ({
      id: `ort:${z.lagerortId}:${z.artikelId}`,
      art: "Verfall",
      titel: z.artikelName,
      wo: z.lagerortName,
      ...verfallStufe(z, jetzt),
      sortierung: z.verfall,
      pfad: "/verwaltung/verfall",
    }));
  return [...imLager, ...gemeldet];
}

function aktiveOrte(db: Leser): Set<string> {
  return new Set(db.select({ id: lagerorte.id }).from(lagerorte).where(eq(lagerorte.aktiv, true)).all().map((o) => o.id));
}

function geraeteFristen(db: Leser, jetzt: Date): Faelligkeit[] {
  const aktiv = aktiveOrte(db);
  return geraeteUebersicht(db, jetzt)
    .filter((g) => g.aktiv && aktiv.has(g.lagerortId) && !g.faelligkeit.keinDatum && g.faelligkeit.ampel !== "gruen")
    .map((g): LagerbuchFaelligkeit => {
      const f = g.faelligkeit;
      const tage = f.tageBisFaellig!;
      const mtk = g.typ === "medizin";
      const zustand = tage < 0
        ? (mtk ? `MTK seit ${tageDativ(-tage)} überfällig` : `seit ${tageDativ(-tage)} abgelaufen`)
        : tage === 0
          ? (mtk ? "MTK heute fällig" : "läuft heute ab")
          : (mtk ? `MTK fällig in ${tageDativ(tage)}` : `läuft in ${tageDativ(tage)} ab`);
      return {
        id: `geraet:${g.id}`,
        art: "Gerät",
        titel: g.name,
        wo: g.lagerortName,
        zustand,
        dringlichkeit: tage < 0 ? "ueberfaellig" : tage === 0 ? "faellig" : "bald",
        sortierung: f.faelligAm!.toISOString(),
        pfad: verwaltungDetailPfad("geraete", g.id),
      };
    });
}

function sauerstoff(db: Leser): Faelligkeit[] {
  return o2FlaschenUebersicht(db)
    .filter((f) => f.aktiv && f.status?.wechseln)
    .map((f): LagerbuchFaelligkeit => ({
      id: `o2:${f.id}`,
      art: "Sauerstoff",
      titel: `Flasche ${f.name}`,
      wo: f.lagerortName,
      zustand: `noch ${f.status!.prozent} %, wechseln`,
      dringlichkeit: "ueberfaellig",
      sortierung: f.letzteMessung?.toISOString() ?? "",
      pfad: verwaltungDetailPfad("sauerstoff", f.id),
    }));
}

function blutzucker(db: Leser, jetzt: Date): Faelligkeit[] {
  return bzGeraeteUebersicht(db, jetzt)
    .filter((g) => g.aktiv && g.faelligkeit.ampel !== "gruen")
    .map((g): LagerbuchFaelligkeit => {
      const f = g.faelligkeit;
      // Heute nach dem Kalendertag in der Suite-Zone, nicht nach `tageBisFaellig` (aufgerundete 24 Stunden).
      const heute = !f.nieGeprueft && !f.ueberfaellig && !!f.faelligAm && heuteIso(f.faelligAm) === heuteIso(jetzt);
      // ⚠️ `nieGeprueft` ZUERST und eigenständig: dort ist `ueberfaellig` false (`domain/bz.ts`).
      const zustand = f.nieGeprueft
        ? (f.nieBestanden ? "noch nie bestanden" : "noch nie kontrolliert")
        : f.ueberfaellig
          ? `Kontrolle seit ${tageDativ(Math.max(1, -(f.tageBisFaellig ?? 0)))} überfällig`
          : heute || f.tageBisFaellig === 0 ? "Kontrolle heute fällig" : `Kontrolle fällig in ${tageDativ(f.tageBisFaellig ?? 0)}`;
      return {
        id: `bz:${g.id}`,
        art: "BZ-Kontrolle",
        titel: g.name,
        wo: g.lagerortName,
        zustand,
        dringlichkeit: f.nieGeprueft || f.ueberfaellig ? "ueberfaellig" : heute ? "faellig" : "bald",
        sortierung: f.faelligAm?.toISOString() ?? "",
        pfad: verwaltungDetailPfad("bz", g.id),
      };
    });
}

function offenePlomben(db: Leser): Faelligkeit[] {
  return db.select({
    id: plomben.id, bezeichnung: plomben.bezeichnung, fachLabel: plomben.fachLabel,
    lagerortId: lagerorte.id, lagerortName: lagerorte.name,
  }).from(plomben)
    .innerJoin(lagerorte, eq(lagerorte.id, plomben.lagerortId))
    .where(and(eq(plomben.aktiv, true), isNull(plomben.nummer), eq(lagerorte.aktiv, true)))
    .all()
    .map((p): LagerbuchFaelligkeit => ({
      id: `plombe:${p.id}`,
      art: "Plombe",
      titel: p.fachLabel ? `${p.bezeichnung} (${p.fachLabel})` : p.bezeichnung,
      wo: p.lagerortName,
      zustand: "nicht gesetzt",
      dringlichkeit: "bald",
      sortierung: "",
      pfad: verwaltungDetailPfad("fahrzeuge", p.lagerortId),
    }));
}
