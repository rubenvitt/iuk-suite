/**
 * GERÄTE AUS DEM LAGERBUCH (IDA-477). Das Lagerbuch führt, was wo auf dem Fahrzeug liegt; die Gerätewartung
 * führt, wann es geprüft werden muss. Eine Akte mit `lagerbuch_id` ist dieselbe Sache in beiden Modulen:
 *
 * - Medizingeräte des Lagerbuchs kommen von selbst (Gruppe Sanität, Art Medizingerät mit MTK), andere Geräte, wenn
 *   jemand sie in der Wartung übernimmt (`uebernehmen`).
 * - Name, Ort, Fahrzeug, Fach und HiOrg-ID kommen bei jedem Abgleich aus dem Lagerbuch; mustert das Lagerbuch aus, mustert
 *   die Wartung mit aus. Zurück holt der Abgleich nie: wer eine Akte in der Wartung ausmustert, behält sie so.
 * - Wartungsplan, Gruppe und Verlauf gehören der Wartung und bleiben.
 * - Das MTK-Datum, das ein Gerät mitbringt, wird seine erste Frist (`startfrist`), keine erfundene Prüfung. Danach
 *   führt die Wartung die Frist und spiegelt sie zurück (`mtkFuerLagerbuch` → `lagerbuch/_lib/bereitstellung.ts`).
 *
 * Das Lagerbuch wird nur über seine Bereitstellung gelesen und beschrieben, nie über seine Datenbank. Kein
 * `"use client"` (Falle 6).
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { kurzname } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import type { BereitgestelltesGeraet } from "@/app/m/lagerbuch/_lib/bereitstellung";
import type { WartungDb } from "../_db/client";
import { art, geraet, gruppe, startfrist } from "../_db/schema";
import { ladeGeraete } from "./daten";
import { geltende } from "./pruefplan";
import { Abgelehnt, neueAdresse, neueId } from "./schreiben";
import { START } from "./startbestand";

/** Was eine Akte aus dem Lagerbuch übernimmt. */
export interface Stammfelder {
  name: string;
  ortArt: "lager" | "fahrzeug";
  ort: string;
  fahrzeugId: string | null;
  fach: string;
  hiorgId: string;
}

const NAME_MAX = 80;
const kuerze = (s: string) => s.trim().slice(0, NAME_MAX);

/** Name, Ort, Fach und HiOrg-ID einer Akte, wie das Lagerbuch sie kennt; der Fahrzeugname wie überall in der Wartung. */
export function stammfelder(g: BereitgestelltesGeraet, fahrzeuge: readonly BereitgestelltesFahrzeug[]): Stammfelder {
  const f = g.einheit.fahrzeugId ? fahrzeuge.find((x) => x.id === g.einheit.fahrzeugId) : undefined;
  return {
    name: kuerze(g.name) || "Gerät",
    ortArt: g.einheit.typ,
    ort: kuerze(f ? kurzname(f) : g.einheit.name) || "Lagerbuch",
    fahrzeugId: f ? f.id : null,
    fach: g.einheit.typ === "fahrzeug" ? kuerze(g.fachLabel ?? "") : "",
    hiorgId: g.hiorgId ?? "",
  };
}

interface Akte extends Stammfelder {
  id: string;
  lagerbuchId: string;
  aktiv: boolean;
}

export interface Abgleichsplan {
  /** Neue Medizingeräte. */
  anlegen: BereitgestelltesGeraet[];
  aendern: { id: string; felder: Stammfelder }[];
  ausmustern: string[];
}

/** Rein: was ein Abgleich am Bestand ändern würde. */
export function planeAbgleich(
  bestand: readonly Akte[],
  lagerbuch: readonly BereitgestelltesGeraet[],
  fahrzeuge: readonly BereitgestelltesFahrzeug[],
): Abgleichsplan {
  const jeLagerbuch = new Map(bestand.map((a) => [a.lagerbuchId, a]));
  const quelle = new Map(lagerbuch.map((g) => [g.id, g]));
  const plan: Abgleichsplan = { anlegen: [], aendern: [], ausmustern: [] };
  for (const g of lagerbuch) {
    const akte = jeLagerbuch.get(g.id);
    if (!akte) {
      if (g.typ === "medizin" && g.aktiv) plan.anlegen.push(g);
      continue;
    }
    if (!g.aktiv) {
      if (akte.aktiv) plan.ausmustern.push(akte.id);
      continue;
    }
    const felder = stammfelder(g, fahrzeuge);
    const anders = (Object.keys(felder) as (keyof Stammfelder)[]).some((k) => felder[k] !== akte[k]);
    if (anders) plan.aendern.push({ id: akte.id, felder });
  }
  // Im Lagerbuch gelöscht (nur ohne Verlauf möglich): die Akte bleibt als Nachweis, aber ausgemustert.
  for (const a of bestand) if (!quelle.has(a.lagerbuchId) && a.aktiv) plan.ausmustern.push(a.id);
  return plan;
}

function ladeVerknuepfte(db: Pick<WartungDb, "select">): Akte[] {
  return db.select({
    id: geraet.id, lagerbuchId: geraet.lagerbuchId, aktiv: geraet.aktiv, name: geraet.name, ortArt: geraet.ortArt, ort: geraet.ort,
    fahrzeugId: geraet.fahrzeugId, fach: geraet.fach, hiorgId: geraet.hiorgId,
  }).from(geraet).where(isNotNull(geraet.lagerbuchId)).all() as Akte[];
}

export interface Abgleichsergebnis {
  angelegt: number;
  geaendert: number;
  ausgemustert: number;
}

function anlegen(
  tx: Parameters<Parameters<WartungDb["transaction"]>[0]>[0],
  g: BereitgestelltesGeraet,
  ziel: { gruppeId: string; artId: string },
  fahrzeuge: readonly BereitgestelltesFahrzeug[],
  jetzt: number,
): string {
  const id = neueId();
  const stamm = stammfelder(g, fahrzeuge);
  tx.insert(geraet).values({
    id, gruppeId: ziel.gruppeId, artId: ziel.artId, lagerbuchId: g.id, ...stamm, kurz: neueAdresse(tx, stamm.name),
    aktiv: true, angelegtAm: jetzt, aktualisiertAm: jetzt,
  }).run();
  if (g.mtkFaellig) tx.insert(startfrist).values({ geraetId: id, pruefartId: START.pruefart.mtk, faelligAm: g.mtkFaellig }).onConflictDoNothing().run();
  return id;
}

/**
 * Der Abgleich. Fehlt Gruppe Sanität oder Art Medizingerät (gelöscht), kommen keine neuen Medizingeräte dazu —
 * der Rest läuft weiter.
 */
export function abgleichen(
  db: WartungDb,
  lagerbuch: readonly BereitgestelltesGeraet[],
  fahrzeuge: readonly BereitgestelltesFahrzeug[],
  jetzt: number,
): Abgleichsergebnis {
  return db.transaction((tx) => {
    const plan = planeAbgleich(ladeVerknuepfte(tx), lagerbuch, fahrzeuge);
    const ziel = { gruppeId: START.gruppe.sanitaet, artId: START.art.medizin };
    const zielDa = !!tx.select({ id: gruppe.id }).from(gruppe).where(eq(gruppe.id, ziel.gruppeId)).get()
      && !!tx.select({ id: art.id }).from(art).where(eq(art.id, ziel.artId)).get();
    let angelegt = 0;
    if (zielDa) for (const g of plan.anlegen) { anlegen(tx, g, ziel, fahrzeuge, jetzt); angelegt++; }
    for (const a of plan.aendern) tx.update(geraet).set({ ...a.felder, aktualisiertAm: jetzt }).where(eq(geraet.id, a.id)).run();
    if (plan.ausmustern.length) {
      tx.update(geraet).set({ aktiv: false, aktualisiertAm: jetzt }).where(inArray(geraet.id, plan.ausmustern)).run();
    }
    return { angelegt, geaendert: plan.aendern.length, ausgemustert: plan.ausmustern.length };
  });
}

/** Lagerbuch-Geräte, die noch keine Akte haben und sich übernehmen lassen (alles außer Medizingeräten). */
export function uebernehmbare(db: Pick<WartungDb, "select">, lagerbuch: readonly BereitgestelltesGeraet[], fahrzeuge: readonly BereitgestelltesFahrzeug[]) {
  const verknuepft = new Set(ladeVerknuepfte(db).map((a) => a.lagerbuchId));
  return lagerbuch
    .filter((g) => g.aktiv && g.typ !== "medizin" && !verknuepft.has(g.id))
    .map((g) => ({ id: g.id, ...stammfelder(g, fahrzeuge) }))
    .sort((a, b) => a.ort.localeCompare(b.ort, "de", { numeric: true }) || a.name.localeCompare(b.name, "de", { numeric: true }));
}

/** Ausgewählte Lagerbuch-Geräte als Akten der Gruppe und Art anlegen (der „Haken“). Liefert die neuen IDs. */
export function uebernehmen(
  db: WartungDb,
  ids: readonly string[],
  ziel: { gruppeId: string; artId: string },
  lagerbuch: readonly BereitgestelltesGeraet[],
  fahrzeuge: readonly BereitgestelltesFahrzeug[],
  jetzt: number,
): string[] {
  if (!db.select({ id: art.id }).from(art).where(eq(art.id, ziel.artId)).get()) throw new Abgelehnt("Diesen Wartungsplan gibt es nicht mehr.", "artId");
  if (!db.select({ id: gruppe.id }).from(gruppe).where(eq(gruppe.id, ziel.gruppeId)).get()) throw new Abgelehnt("Diese Gruppe gibt es nicht mehr.", "gruppeId");
  return db.transaction((tx) => {
    const frei = new Map(uebernehmbare(tx, lagerbuch, fahrzeuge).map((g) => [g.id, g]));
    const quelle = new Map(lagerbuch.map((g) => [g.id, g]));
    return ids.map((id) => {
      if (!frei.has(id)) throw new Abgelehnt("Ein Gerät ist schon übernommen oder nicht mehr im Lagerbuch. Bitte die Seite neu laden.");
      return anlegen(tx, quelle.get(id)!, ziel, fahrzeuge, jetzt);
    });
  });
}

/**
 * Die MTK-Fristen, die zurück ins Lagerbuch gehen: je verknüpftes, aktives Gerät, an dem die MTK gilt und eine
 * Frist hat (aus einer Erledigung oder der ersten Frist).
 */
export function mtkFuerLagerbuch(db: WartungDb, heute: string): { lagerbuchId: string; faellig: string }[] {
  const akten = db.select({ id: geraet.id, lagerbuchId: geraet.lagerbuchId }).from(geraet)
    .where(and(isNotNull(geraet.lagerbuchId), eq(geraet.aktiv, true))).all();
  if (akten.length === 0) return [];
  const lb = new Map(akten.map((a) => [a.id, a.lagerbuchId!]));
  return ladeGeraete(db, { gruppen: null, heute, ids: akten.map((a) => a.id) }).flatMap((g) => {
    if (!geltende(g.plan).some((v) => v.id === START.pruefart.mtk)) return [];
    const stand = g.staende.find((s) => s.vorlage.id === START.pruefart.mtk);
    return stand?.faelligAm ? [{ lagerbuchId: lb.get(g.id)!, faellig: stand.faelligAm }] : [];
  });
}
