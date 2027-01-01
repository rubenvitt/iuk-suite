/**
 * IDA-540 — TASCHEN IM FACHPLAN SCHREIBEN. Was eine Tasche ist, steht in `_lib/domain/taschen.ts`.
 * Wie in `fachinhalt.ts`: keine eigene Transaktion, ein Grund für die Person ist ein `FachFehler`.
 */
import { eq } from "drizzle-orm";
import { faecher, newId } from "../../_db/schema";
import type { FachEntwurf } from "../domain/eigenerPlan";
import type { TaschenUmriss, Umriss } from "../domain/grundriss";
import { fachSchluessel, seiteTragbar } from "../domain/laufweg";
import { amFahrzeug, kurzName, nameInTasche, namensKopf, TASCHEN_FAECHER } from "../domain/taschen";
import { faecherVonPlan, type FachZeile } from "../lesepfade/fachplaene";
import type { Tx } from "./abbuchung";
import { FachFehler } from "./fachFehler";
import { labelsNachziehen } from "./fachLabels";

const NAME_HOECHST = 80;
const gleich = (a: string, b: string) => fachSchluessel(a) === fachSchluessel(b);

/** Trägt die Fächer eines Entwurfs in einen Plan ein, Taschen vor ihren Fächern. */
export function faecherEintragen(tx: Tx, fachplanId: string, entwurf: readonly FachEntwurf[]): void {
  const taschen = new Map<string, string>();
  for (const { kasten, tasche, umriss, ...f } of [...entwurf].sort((a, b) => Number(!a.umriss) - Number(!b.umriss))) {
    const id = newId();
    if (umriss) taschen.set(f.name, id);
    tx.insert(faecher).values({
      id, fachplanId, ...f, ...(kasten ?? {}), umriss: (umriss as TaschenUmriss | null | undefined) ?? null,
      tascheId: umriss ? null : tasche ? taschen.get(tasche) ?? null : null,
    }).run();
  }
}

/** Schreibt die gezeigte Folge fest. Ohne Tasche bleibt jeder Schritt, wie er ist. */
export function schritteFesthalten(tx: Tx, planId: string): void {
  const plan = faecherVonPlan(tx, planId);
  if (!plan.some((f) => f.umriss)) return;
  plan.forEach((f, i) => tx.update(faecher).set({ schritt: i + 1 }).where(eq(faecher.id, f.id)).run());
}

/**
 * Gibt einem Fach einen anderen Namen und zieht ihn überall nach; der neue Name kommt zurück. In
 * einer Tasche reicht der kurze Name. Heißt eine Tasche anders, ziehen ihre Fächer mit.
 */
export function fachNeuNennen(tx: Tx, planId: string, fach: FachZeile, name: string): string {
  const plan = faecherVonPlan(tx, planId);
  const neu = fach.tasche && !fach.umriss ? nameInTasche(fach.tasche, name.trim()) : name.trim();
  const mit = fach.umriss ? plan.filter((f) => f.tasche === fach.name && f.id !== fach.id) : [];
  const um = [{ f: fach, neu }, ...mit.map((f) => ({ f, neu: nameInTasche(neu, kurzName(f.name, fach.name) ?? f.name) }))];
  for (const u of um) {
    if (u.neu.length > NAME_HOECHST) throw new FachFehler("Der Name ist zu lang.");
    if (plan.some((f) => !um.some((x) => x.f.id === f.id) && gleich(f.name, u.neu)) || (u.f !== fach && gleich(u.neu, neu))) {
      throw new FachFehler(`„${u.neu}“ gibt es schon.`);
    }
  }
  for (const u of um) {
    if (u.f.name === u.neu) continue;
    tx.update(faecher).set({ name: u.neu }).where(eq(faecher.id, u.f.id)).run();
    labelsNachziehen(tx, planId, u.f.name, u.neu);
  }
  return neu;
}

/**
 * Macht aus einem Fach eine Tasche. Was darin liegt, steht danach unter „Ohne Fach“, bis es jemand
 * verteilt. Heißen mehrere Fächer „Rucksack – …“, kommen sie zusammen in eine Tasche „Rucksack“ und
 * behalten ihren Inhalt; sonst beginnt sie mit den üblichen Fächern ihres Umrisses.
 */
export function tascheEinrichten(tx: Tx, planId: string, fach: FachZeile, umriss: TaschenUmriss): string {
  if (fach.tasche) throw new FachFehler("Das gehört schon zu einer Tasche.");
  const aussen = faecherVonPlan(tx, planId).filter((f) => amFahrzeug(f) && !f.umriss);
  const kopf = namensKopf(fach.name);
  const mitKopf = (k: string) => aussen.filter((f) => { const n = namensKopf(f.name); return n !== null && gleich(n, k); });
  // „Heck – links“ und „Heck – rechts“ sind keine Tasche; „Rucksack – Deckel“ und „Rucksack – Front“ schon.
  const name = kopf && seiteTragbar(kopf) && mitKopf(kopf).length > 1 ? kopf : fach.name;
  const inhalt = mitKopf(name).filter((f) => !gleich(f.name, name));
  const da = aussen.find((f) => gleich(f.name, name));
  const reihenfolge = Math.max(0, ...aussen.filter((f) => f.seite === "tragbar").map((f) => f.reihenfolge)) + 1;
  const id = da?.id ?? newId();
  if (da) tx.update(faecher).set({ umriss }).where(eq(faecher.id, id)).run();
  else tx.insert(faecher).values({ id, fachplanId: planId, name, seite: "tragbar", reihenfolge, schritt: fach.schritt, umriss }).run();

  const vorschlag = TASCHEN_FAECHER[umriss];
  if (inhalt.length > 0) {
    inhalt.forEach((f, i) => {
      // Die üblichen Plätze zuerst, weitere Fächer in Reihen darunter.
      const kasten = vorschlag[i]?.kasten ?? { x: 2 + ((i * 7) % 28), y: 12 + (Math.floor((i * 7) / 28) % 2) * 2, breite: 6, hoehe: 2 };
      const neu = nameInTasche(name, f.name.trim().slice(namensKopf(f.name)!.length).replace(/^\s+[–—-]\s+/, ""));
      tx.update(faecher).set({ tascheId: id, ...kasten }).where(eq(faecher.id, f.id)).run();
      if (neu !== f.name) {
        tx.update(faecher).set({ name: neu }).where(eq(faecher.id, f.id)).run();
        labelsNachziehen(tx, planId, f.name, neu);
      }
    });
  } else {
    vorschlag.forEach((v, i) => {
      const voll = nameInTasche(name, v.name);
      if (voll.length > NAME_HOECHST) throw new FachFehler("Der Name ist zu lang.");
      tx.insert(faecher).values({
        id: newId(), fachplanId: planId, name: voll, seite: "tragbar", reihenfolge: reihenfolge + i + 1,
        schritt: fach.schritt, tascheId: id, ...v.kasten,
      }).run();
    });
  }
  schritteFesthalten(tx, planId);
  return name;
}

/** Löst eine Tasche auf: ihre Fächer liegen wieder am Fahrzeug, mit Namen und Inhalt wie bisher. */
export function tascheAufloesen(tx: Tx, planId: string, tasche: FachZeile): void {
  if (!tasche.umriss) throw new FachFehler("Das ist keine Tasche.");
  tx.update(faecher).set({ tascheId: null, x: null, y: null, breite: null, hoehe: null }).where(eq(faecher.tascheId, tasche.id)).run();
  tx.update(faecher).set({ umriss: null }).where(eq(faecher.id, tasche.id)).run();
  schritteFesthalten(tx, planId);
}

export function tascheUmriss(tx: Tx, tasche: FachZeile, umriss: Umriss): void {
  if (!tasche.umriss) throw new FachFehler("Das ist keine Tasche.");
  tx.update(faecher).set({ umriss: umriss as TaschenUmriss }).where(eq(faecher.id, tasche.id)).run();
}
