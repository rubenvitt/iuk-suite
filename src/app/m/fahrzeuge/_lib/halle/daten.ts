/**
 * HALLENPLÄNE in der Datenbank (IDA-492): je Standort höchstens einer, gespeichert als Ganzes. Die Regeln stehen in
 * `regeln.ts`.
 *
 * EIN FAHRZEUG STEHT HÖCHSTENS EINMAL, über alle Pläne: ein Plan zeigt nur Fahrzeuge seines Standorts, und jedes
 * Fahrzeug hat genau einen. Zieht es um oder ist es gelöscht, ist sein alter Platz beim nächsten Laden frei; die
 * Zeile muss dafür niemand anfassen.
 */
import { eq } from "drizzle-orm";
import type { FahrzeugeDb } from "../../_db/client";
import { hallenplan } from "../../_db/schema";
import { fahrzeugTitel } from "../akte/anzeige";
import { ladeAkten } from "../akte/daten";
import { listeFahrzeuge } from "../daten";
import { offeneMeldungen, TechnikFehler } from "../technik/daten";
import { NEUE_FLAECHE, planEingabe, type Hallenplan, type HallenFahrzeug, type PlanEingabe } from "./regeln";

type Zeile = typeof hallenplan.$inferSelect;

function alsPlan(z: Zeile, fahrzeugIds: ReadonlySet<string>): Hallenplan {
  // Was von Hand in der Spalte steht und nicht passt, ist kein Grundriss; der Stand bleibt, damit Speichern geht.
  const e = planEingabe.safeParse({ stand: z.stand, breite: z.breite, laenge: z.laenge, teile: z.teile });
  if (!e.success) return { standort: z.standort, stand: z.stand, ...NEUE_FLAECHE, teile: [] };
  return {
    standort: z.standort, stand: z.stand, breite: e.data.breite, laenge: e.data.laenge,
    teile: e.data.teile.map((t) => (t.fahrzeugId !== null && !fahrzeugIds.has(t.fahrzeugId) ? { ...t, fahrzeugId: null } : t)),
  };
}

const idsAm = (db: FahrzeugeDb, standort: string): Set<string> => new Set(listeFahrzeuge(db).filter((f) => f.standort === standort).map((f) => f.id));

/** Der Plan eines Standorts; ohne Zeile ein leerer mit `stand: 0`. */
export function ladePlan(db: FahrzeugeDb, standort: string): Hallenplan {
  const z = db.select().from(hallenplan).where(eq(hallenplan.standort, standort)).get();
  return z ? alsPlan(z, idsAm(db, standort)) : { standort, stand: 0, ...NEUE_FLAECHE, teile: [] };
}

/** Standorte mit einem Grundriss, sortiert; für die Ansichten der Hallentafel. */
export function standorteMitPlan(db: FahrzeugeDb): string[] {
  return db.select({ standort: hallenplan.standort }).from(hallenplan).all().map((z) => z.standort).sort((a, b) => a.localeCompare(b, "de"));
}

/** Alle Standorte: die der Fahrzeuge und die mit einem Grundriss. */
export function standorte(db: FahrzeugeDb): string[] {
  return [...new Set([...listeFahrzeuge(db).map((f) => f.standort), ...standorteMitPlan(db)])].sort((a, b) => a.localeCompare(b, "de"));
}

/** Die Fahrzeuge eines Standorts, auch die außer Dienst (sie stehen trotzdem in der Halle). */
export function hallenFahrzeuge(db: FahrzeugeDb, standort: string): HallenFahrzeug[] {
  const offen = offeneMeldungen(db);
  return ladeAkten(db, { mitInaktiven: true }).filter((a) => a.fahrzeug.standort === standort).map(({ fahrzeug: f, technik }) => ({
    id: f.id, titel: fahrzeugTitel(f), aktiv: f.aktiv, einsatz: f.einsatz, meldungen: offen.get(f.id) ?? [],
    masse: { laengeCm: technik.laengeCm, breiteCm: technik.breiteCm, hoeheCm: technik.hoeheCm },
  }));
}

/**
 * Speichert den ganzen Grundriss. Der Stand muss der sein, auf dem bearbeitet wurde: sonst überschriebe die zweite
 * Person still die Arbeit der ersten. Ein Grundriss ohne Teile ist keiner, seine Zeile fällt weg.
 */
export function speicherePlan(db: FahrzeugeDb, standort: string, e: PlanEingabe, jetzt = new Date()): void {
  db.transaction((tx) => {
    const leser = tx as unknown as FahrzeugeDb;
    if (!standorte(leser).includes(standort)) throw new TechnikFehler("Diesen Standort gibt es nicht mehr. Lad die Seite neu.");
    const alt = tx.select({ stand: hallenplan.stand }).from(hallenplan).where(eq(hallenplan.standort, standort)).get();
    if ((alt?.stand ?? 0) !== e.stand) throw new TechnikFehler("Jemand hat den Grundriss inzwischen geändert. Lad die Seite neu.");
    if (e.teile.length === 0) {
      tx.delete(hallenplan).where(eq(hallenplan.standort, standort)).run();
      return;
    }
    const ids = idsAm(leser, standort);
    const werte = {
      stand: e.stand + 1, breite: e.breite, laenge: e.laenge, geaendertAm: jetzt,
      teile: e.teile.map((t) => (t.fahrzeugId !== null && !ids.has(t.fahrzeugId) ? { ...t, fahrzeugId: null } : t)),
    };
    tx.insert(hallenplan).values({ standort, ...werte }).onConflictDoUpdate({ target: hallenplan.standort, set: werte }).run();
  });
}
