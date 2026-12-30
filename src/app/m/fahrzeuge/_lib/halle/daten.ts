/**
 * HALLENPLÄNE in der Datenbank (IDA-492, mehrere je Standort seit IDA-497), jeder gespeichert als Ganzes. Die Regeln
 * stehen in `regeln.ts`.
 *
 * EIN FAHRZEUG STEHT HÖCHSTENS EINMAL, über alle Pläne: ein Plan zeigt nur Fahrzeuge seines Standorts, und wer es in
 * einer Halle abstellt, nimmt es aus den anderen Hallen des Standorts heraus. Zieht es um oder ist es gelöscht, ist
 * sein alter Platz beim nächsten Laden frei; die Zeile muss dafür niemand anfassen.
 */
import { and, eq, ne } from "drizzle-orm";
import type { FahrzeugeDb } from "../../_db/client";
import { hallenplan } from "../../_db/schema";
import { fahrzeugTitel } from "../akte/anzeige";
import { ladeAkte, ladeAkten } from "../akte/daten";
import { listeFahrzeuge, NichtGefunden } from "../daten";
import { offeneMeldungen, TechnikFehler } from "../technik/daten";
import { hallenTitel, leseTeile, passt, schneideZu, stelleAb, TERMINE, type Hallenplan, type HallenFahrzeug, type PlanEingabe, type PlanTeil, type StellplatzWahl, type StellplatzZiel } from "./regeln";

type Zeile = typeof hallenplan.$inferSelect;

const nachName = (a: Pick<Zeile, "standort" | "name">, b: Pick<Zeile, "standort" | "name">): number =>
  a.standort.localeCompare(b.standort, "de") || a.name.localeCompare(b.name, "de", { numeric: true });

const nurVonHier = (teile: readonly PlanTeil[], ids: ReadonlySet<string>): PlanTeil[] =>
  teile.map((t) => (t.fahrzeugId !== null && !ids.has(t.fahrzeugId) ? { ...t, fahrzeugId: null } : t));

function alsPlan(z: Zeile, fahrzeugIds: ReadonlySet<string>): Hallenplan {
  // Was von Hand in der Spalte steht und nicht passt, ist kein Grundriss; der Stand bleibt, damit Speichern geht.
  const teile = leseTeile(z.teile) ?? [];
  return { id: z.id, standort: z.standort, name: z.name, stand: z.stand, ...schneideZu(nurVonHier(teile, fahrzeugIds)) };
}

const idsAm = (db: FahrzeugeDb, standort: string): Set<string> => new Set(listeFahrzeuge(db).filter((f) => f.standort === standort).map((f) => f.id));

/** Die Hallen eines Standorts nach Namen. */
export function ladePlaene(db: FahrzeugeDb, standort: string): Hallenplan[] {
  const ids = idsAm(db, standort);
  return db.select().from(hallenplan).where(eq(hallenplan.standort, standort)).all().sort(nachName).map((z) => alsPlan(z, ids));
}

/** Alle Hallen nach Standort und Namen, ohne ihren Inhalt; für die Ansichten der Hallentafel. */
export function hallen(db: FahrzeugeDb): Pick<Hallenplan, "id" | "standort" | "name">[] {
  return db.select({ id: hallenplan.id, standort: hallenplan.standort, name: hallenplan.name }).from(hallenplan).all().sort(nachName);
}

/** Alle Standorte: die der Fahrzeuge und die mit einem Grundriss. */
export function standorte(db: FahrzeugeDb): string[] {
  return [...new Set([...listeFahrzeuge(db).map((f) => f.standort), ...hallen(db).map((h) => h.standort)])].sort((a, b) => a.localeCompare(b, "de"));
}

/** Die Fahrzeuge eines Standorts, auch die außer Dienst (sie stehen trotzdem in der Halle). */
export function hallenFahrzeuge(db: FahrzeugeDb, standort: string): HallenFahrzeug[] {
  const offen = offeneMeldungen(db);
  return ladeAkten(db, { mitInaktiven: true }).filter((a) => a.fahrzeug.standort === standort).map(({ fahrzeug: f, technik }) => ({
    id: f.id, titel: fahrzeugTitel(f), aktiv: f.aktiv, einsatz: f.einsatz, meldungen: offen.get(f.id) ?? [],
    masse: { laengeCm: technik.laengeCm, breiteCm: technik.breiteCm, hoeheCm: technik.hoeheCm },
  }));
}

/** Alle Stellplätze am Standort eines Fahrzeugs, für die Auswahl in seiner Akte. */
export function stellplaetzeFuer(db: FahrzeugeDb, fahrzeugId: string): StellplatzWahl[] {
  const akte = ladeAkte(db, fahrzeugId);
  if (!akte) return [];
  const titel = new Map(listeFahrzeuge(db).map((f) => [f.id, fahrzeugTitel(f)]));
  return ladePlaene(db, akte.fahrzeug.standort).flatMap((p) => p.teile.filter((t) => t.art === "platz").map((t): StellplatzWahl => ({
    planId: p.id, halle: p.name, platzId: t.id, name: t.name || "Stellplatz", hier: t.fahrzeugId === fahrzeugId,
    belegt: t.fahrzeugId !== null && t.fahrzeugId !== fahrzeugId ? titel.get(t.fahrzeugId) ?? null : null, zuGross: passt(t, akte.technik).zuGross,
  })));
}

/** Nimmt Fahrzeuge aus den anderen Hallen des Standorts heraus, wenn sie hier stehen. */
function raeumeAnderswo(tx: FahrzeugeDb, standort: string, planId: string, fahrzeugIds: ReadonlySet<string>, jetzt: Date): void {
  if (fahrzeugIds.size === 0) return;
  for (const z of tx.select().from(hallenplan).where(and(eq(hallenplan.standort, standort), ne(hallenplan.id, planId))).all()) {
    const teile = leseTeile(z.teile);
    if (!teile?.some((t) => t.fahrzeugId !== null && fahrzeugIds.has(t.fahrzeugId))) continue;
    tx.update(hallenplan).set({
      teile: teile.map((t) => (t.fahrzeugId !== null && fahrzeugIds.has(t.fahrzeugId) ? { ...t, fahrzeugId: null } : t)), stand: z.stand + 1, geaendertAm: jetzt,
    }).where(eq(hallenplan.id, z.id)).run();
  }
}

/**
 * Speichert eine Halle; eine neue bringt ihre Kennung mit (`stand: 0`). Der Stand muss der sein, auf dem bearbeitet
 * wurde: sonst überschriebe die zweite Person still die Arbeit der ersten. Ein Grundriss ohne Teile ist keiner, seine
 * Zeile fällt weg.
 */
export function speicherePlan(db: FahrzeugeDb, id: string, e: PlanEingabe, jetzt = new Date()): void {
  db.transaction((t) => {
    const tx = t as unknown as FahrzeugeDb;
    if (!standorte(tx).includes(e.standort)) throw new TechnikFehler("Diesen Standort gibt es nicht mehr. Lad die Seite neu.");
    const alt = tx.select().from(hallenplan).where(eq(hallenplan.id, id)).get();
    if ((alt?.stand ?? 0) !== e.stand || (alt && alt.standort !== e.standort)) throw new TechnikFehler("Jemand hat den Grundriss inzwischen geändert. Lad die Seite neu.");
    if (e.teile.length === 0) {
      tx.delete(hallenplan).where(eq(hallenplan.id, id)).run();
      return;
    }
    if (hallen(tx).some((h) => h.id !== id && h.standort === e.standort && h.name === e.name)) throw new TechnikFehler("So heißt hier schon eine Halle.", "name");
    const { breite, laenge, teile } = schneideZu(nurVonHier(e.teile, idsAm(tx, e.standort)));
    raeumeAnderswo(tx, e.standort, id, new Set(teile.flatMap((x) => x.fahrzeugId ?? [])), jetzt);
    const werte = { name: e.name, stand: e.stand + 1, breite, laenge, teile, geaendertAm: jetzt };
    tx.insert(hallenplan).values({ id, standort: e.standort, ...werte }).onConflictDoUpdate({ target: hallenplan.id, set: werte }).run();
  });
}

/**
 * Stellt ein Fahrzeug auf einen Stellplatz seines Standorts oder nimmt es herunter (`null`). Wer dort stand, steht
 * danach ohne Stellplatz da. `false` = es stand schon so.
 */
export function setzeStellplatz(db: FahrzeugeDb, fahrzeugId: string, ziel: StellplatzZiel, jetzt = new Date()): boolean {
  return db.transaction((t) => {
    const tx = t as unknown as FahrzeugeDb;
    const f = listeFahrzeuge(tx).find((x) => x.id === fahrzeugId);
    if (!f) throw new NichtGefunden();
    if (ziel) {
      const z = tx.select().from(hallenplan).where(and(eq(hallenplan.id, ziel.planId), eq(hallenplan.standort, f.standort))).get();
      const teile = z ? leseTeile(z.teile) : null;
      const platz = teile?.find((x) => x.id === ziel.platzId && x.art === "platz");
      if (!z || !teile || !platz) throw new TechnikFehler("Diesen Stellplatz gibt es nicht mehr. Lad die Seite neu.");
      if (platz.fahrzeugId === fahrzeugId) return false;
      tx.update(hallenplan).set({ teile: stelleAb(teile, platz.id, fahrzeugId), stand: z.stand + 1, geaendertAm: jetzt }).where(eq(hallenplan.id, z.id)).run();
    }
    raeumeAnderswo(tx, f.standort, ziel?.planId ?? "", new Set([fahrzeugId]), jetzt);
    return true;
  });
}

/** Was ein Bildschirm zeigen kann (IDA-502): die Termine und jeder Grundriss. */
export function waehlbareAnsichten(db: FahrzeugeDb): { value: string; label: string }[] {
  const alle = hallen(db);
  return [{ value: TERMINE, label: "Termine" }, ...alle.map((h) => ({ value: h.id, label: hallenTitel(h, alle.filter((x) => x.standort === h.standort).length) }))];
}
