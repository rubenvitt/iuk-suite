/**
 * IDA-538 — DIE FACHPFLEGE: was die Seite eines Fahrzeugs, einer Tasche oder einer Vorlage an
 * Fächern und ihrem Inhalt ändert. Eine Einheit und eine Vorlage werden mit denselben Schritten
 * gepflegt (`Ziel`).
 *
 * Kein "use client", keine eigene Transaktion: `_actions/faecher.ts` öffnet sie und merkt den
 * Rückweg. Ein Grund für die Person ist ein `FachFehler`, und dann wird nichts geschrieben.
 *
 * SOLL gilt nur für diese Einheit (Abweichung von der Vorlage), bis jemand „Für alle" wählt
 * (`fuerAlle`). DIE FÄCHER SELBST gehören dem Fachplan und gelten für jede Einheit auf ihm; wer sie
 * nur hier ändern will, macht zuerst einen eigenen Plan daraus (`eigenerPlanAusGemeinsamem`).
 */
import { and, eq } from "drizzle-orm";
import {
  artikel, bzGeraete, fachplaene, faecher, fahrzeugTemplates, geraete, lagerorte, newId, o2Flaschen, plomben,
  sollPositionen, templatePositionen,
} from "../../_db/schema";
import { eigenerPlanName, planAusFaechern, planKopie, type FachEntwurf } from "../domain/eigenerPlan";
import { freierPlatz, kastenKlemmen, mitKasten, type EigenerUmriss, type Kasten, type TaschenUmriss, type Umriss } from "../domain/grundriss";
import { fachSchluessel, type Seite } from "../domain/laufweg";
import { amFahrzeug, kurzName, naechsterName, nameInTasche } from "../domain/taschen";
import { sollMaxNorm } from "../domain/sollBereich";
import type { Ziel } from "../fachpflege";
import { istEntnahmebox } from "../konstanten";
import { einheitenAufPlaenen, faecherVonPlan, umrissVon } from "../lesepfade/fachplaene";
import { planDerVorlage } from "../lesepfade/vorlagenPlan";
import { naechsteSortierung, REIHENFOLGE_VERALTET, vollstaendigeReihenfolge } from "../reihenfolge";
import type { Tx } from "./abbuchung";
import { FachFehler } from "./fachFehler";
import { faecherEintragen, faecherUmhaengen, fachNeuNennen, schritteFesthalten, tascheAufloesen, tascheAusFaechern, tascheEinrichten, tascheUmriss } from "./taschen";
import { bereinigeVerfallOhneAktivesSoll } from "./lagerortVerfall";
import { entferneSollPosition } from "./sollPosition";
import { syncFahrzeugTemplate } from "./templateSync";

export type DingArt = "soll" | "geraet" | "bz" | "flasche" | "plombe";

const VERALTET = "Das gibt es nicht mehr. Lade die Seite neu.";
const EINHEIT_FEHLT = "Diese Einheit gibt es nicht mehr. Lade die Seite neu.";
const VORLAGE_FEHLT = "Diese Vorlage gibt es nicht mehr. Lade die Seite neu.";

type SollRow = typeof sollPositionen.$inferSelect;
type TpRow = typeof templatePositionen.$inferSelect;

function einheitVon(tx: Tx, id: string) {
  const e = tx.select().from(lagerorte).where(and(eq(lagerorte.id, id), eq(lagerorte.typ, "fahrzeug"))).get();
  if (!e) throw new FachFehler(EINHEIT_FEHLT);
  return e;
}
function vorlageVon(tx: Tx, id: string) {
  const t = tx.select().from(fahrzeugTemplates).where(eq(fahrzeugTemplates.id, id)).get();
  if (!t) throw new FachFehler(VORLAGE_FEHLT);
  return t;
}
const sollVon = (tx: Tx, einheitId: string) =>
  tx.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, einheitId)).all();
const tpVon = (tx: Tx, templateId: string) =>
  tx.select().from(templatePositionen).where(eq(templatePositionen.templateId, templateId)).all();
const einheitenDerVorlage = (tx: Tx, templateId: string) =>
  tx.select({ id: lagerorte.id }).from(lagerorte)
    .where(and(eq(lagerorte.templateId, templateId), eq(lagerorte.typ, "fahrzeug"))).all().map((e) => e.id);
const gleichesFach = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : fachSchluessel(a) === fachSchluessel(b);

/* ---------- Plan ---------- */

function legePlanAn(tx: Tx, args: { name: string; einheitId: string | null; umriss: Umriss; faecher: FachEntwurf[] }): string {
  const vergeben = new Set(tx.select({ name: fachplaene.name }).from(fachplaene).all().map((p) => fachSchluessel(p.name)));
  let name = eigenerPlanName(args.name, vergeben);
  if (args.einheitId === null && name !== args.name) {
    for (let i = 2; vergeben.has(fachSchluessel(name = `${args.name} ${i}`)); i++);
  }
  const id = newId();
  tx.insert(fachplaene).values({ id, name, createdAt: new Date(), einheitId: args.einheitId, umriss: args.umriss }).run();
  faecherEintragen(tx, id, args.faecher);
  return id;
}

/** Jedes Label, das an der Einheit vorkommt. */
function labelsAnEinheit(tx: Tx, id: string): string[] {
  const von = (zeilen: { fachLabel: string | null; aktiv: boolean }[]) =>
    zeilen.flatMap((z) => (z.aktiv && z.fachLabel ? [z.fachLabel] : []));
  return [
    ...sollVon(tx, id).sort((a, b) => a.sort - b.sort).flatMap((z) => (z.entfernt ? [] : [z.fachLabel])),
    ...von(tx.select().from(geraete).where(eq(geraete.lagerortId, id)).all()),
    ...von(tx.select().from(bzGeraete).where(eq(bzGeraete.lagerortId, id)).all()),
    ...von(tx.select().from(o2Flaschen).where(eq(o2Flaschen.lagerortId, id)).all()),
    ...von(tx.select().from(plomben).where(eq(plomben.lagerortId, id)).all()),
  ];
}

/**
 * Der Fachplan des Ziels; fehlt er, entsteht er aus dem, was da ist. Eine Einheit nimmt den ihrer
 * Vorlage, sonst bekommt sie einen eigenen aus ihren Labels. Eine Vorlage bekommt einen gemeinsamen
 * und gibt ihn den Einheiten ohne Plan weiter. Danach steht jedes benutzte Label im Plan.
 */
export function planSichern(tx: Tx, ziel: Ziel): string {
  let planId: string;
  let labels: string[];
  if (ziel.art === "einheit") {
    const e = einheitVon(tx, ziel.id);
    labels = labelsAnEinheit(tx, e.id);
    planId = e.fachplanId
      ?? (e.templateId ? planDerVorlage(tx, e.templateId) : null)
      ?? tx.select({ id: fachplaene.id }).from(fachplaene).where(eq(fachplaene.einheitId, e.id)).get()?.id
      ?? legePlanAn(tx, { name: e.name, einheitId: e.id, umriss: e.einheitenart === "tasche" ? "ohne" : "lang", faecher: planAusFaechern(labels, new Map()) });
    if (planId !== e.fachplanId) tx.update(lagerorte).set({ fachplanId: planId }).where(eq(lagerorte.id, e.id)).run();
  } else {
    const t = vorlageVon(tx, ziel.id);
    labels = tpVon(tx, t.id).sort((a, b) => a.sort - b.sort).map((p) => p.fachLabel);
    planId = planDerVorlage(tx, t.id)
      ?? legePlanAn(tx, { name: t.name, einheitId: null, umriss: "lang", faecher: planAusFaechern(labels, new Map()) });
    if (planId !== t.fachplanId) tx.update(fahrzeugTemplates).set({ fachplanId: planId }).where(eq(fahrzeugTemplates.id, t.id)).run();
    for (const id of einheitenDerVorlage(tx, t.id)) {
      if (!einheitVon(tx, id).fachplanId) tx.update(lagerorte).set({ fachplanId: planId }).where(eq(lagerorte.id, id)).run();
    }
  }
  const bekannt = new Set(faecherVonPlan(tx, planId).map((f) => fachSchluessel(f.name)));
  for (const l of labels) {
    if (bekannt.has(fachSchluessel(l))) continue;
    bekannt.add(fachSchluessel(l));
    fuegeFachEin(tx, planId, l.trim());
  }
  return planId;
}

/**
 * Ein neues Fach ans Ende des Laufwegs; auf einem gezeichneten Plan an die erste freie Stelle. Ein
 * Name „Notfallrucksack – …“ kommt in diese Tasche (IDA-540), ans Ende ihrer Fächer.
 */
function fuegeFachEin(tx: Tx, planId: string, name: string): string {
  const plan = faecherVonPlan(tx, planId);
  const tasche = plan.find((f) => f.umriss && ![null, name].includes(kurzName(name, f.name)));
  const da = plan.filter((f) => (tasche ? f.tasche === tasche.name && !f.umriss : amFahrzeug(f)));
  const seite: Seite = tasche ? "tragbar" : "innen";
  const kasten = tasche || da.some((f) => f.kasten) ? freierPlatz(mitKasten(da).map((f) => f.kasten)) : null;
  const id = newId();
  tx.insert(faecher).values({
    id, fachplanId: planId, name, seite,
    reihenfolge: naechsteSortierung(da.filter((f) => f.seite === seite).map((f) => f.reihenfolge)),
    schritt: naechsteSortierung(plan.map((f) => f.schritt)),
    ...(kasten ?? {}), tascheId: tasche?.id ?? null,
  }).run();
  schritteFesthalten(tx, planId);
  return id;
}

/** Legt „Fach n" an (oder `name`), am Fahrzeug oder in einer Tasche, und nennt Namen und Kennung. */
export function fachAnlegen(tx: Tx, ziel: Ziel, name?: string, tasche?: string): { id: string; name: string } {
  const planId = planSichern(tx, ziel);
  const plan = faecherVonPlan(tx, planId);
  const da = new Set(plan.map((f) => fachSchluessel(f.name)));
  if (tasche !== undefined) {
    const t = plan.find((f) => f.umriss && gleichesFach(f.name, tasche));
    if (!t) throw new FachFehler("Diese Tasche gibt es nicht mehr. Lade die Seite neu.");
    const voll = name ? nameInTasche(t.name, name.trim()) : naechsterName(t.name, plan.map((f) => f.name));
    if (da.has(fachSchluessel(voll))) throw new FachFehler(`„${kurzName(voll, t.name)}“ gibt es schon.`);
    return { id: fuegeFachEin(tx, planId, voll), name: voll };
  }
  let n = name?.trim();
  if (n) {
    if (da.has(fachSchluessel(n))) throw new FachFehler(`„${n}“ gibt es schon.`);
  } else {
    let i = plan.filter(amFahrzeug).length + 1;
    while (da.has(fachSchluessel(`Fach ${i}`))) i++;
    n = `Fach ${i}`;
  }
  return { id: fuegeFachEin(tx, planId, n), name: n };
}

function fachImPlan(tx: Tx, ziel: Ziel, name: string) {
  const planId = planSichern(tx, ziel);
  const fach = faecherVonPlan(tx, planId).find((f) => gleichesFach(f.name, name));
  if (!fach) throw new FachFehler("Dieses Fach gibt es nicht mehr. Lade die Seite neu.");
  return { planId, fach };
}

export function fachUmbenennen(tx: Tx, ziel: Ziel, alt: string, neu: string): string {
  const { planId, fach } = fachImPlan(tx, ziel, alt);
  return fachNeuNennen(tx, planId, fach, neu);
}

/* ---------- Taschen (IDA-540, `taschen.ts`) ---------- */

export function tascheAnlegen(tx: Tx, ziel: Ziel, name: string, umriss: TaschenUmriss): string {
  const { planId, fach } = fachImPlan(tx, ziel, name);
  return tascheEinrichten(tx, planId, fach, umriss);
}

/** Die genannten Fächer in der Folge des Plans; fehlt eines, ist die Seite veraltet. */
function faecherImPlan(tx: Tx, ziel: Ziel, namen: readonly string[]) {
  const planId = planSichern(tx, ziel);
  const gesucht = new Set(namen.map(fachSchluessel));
  const gewaehlt = faecherVonPlan(tx, planId).filter((f) => gesucht.has(fachSchluessel(f.name)));
  if (gewaehlt.length !== gesucht.size) throw new FachFehler("Ein Fach gibt es nicht mehr. Lade die Seite neu.");
  return { planId, gewaehlt };
}

/** IDA-542: macht aus den gewählten Fächern eine Tasche; sie behalten ihren Inhalt. */
export function tascheZusammenstellen(tx: Tx, ziel: Ziel, namen: readonly string[], name: string, umriss: TaschenUmriss): string {
  const { planId, gewaehlt } = faecherImPlan(tx, ziel, namen);
  return tascheAusFaechern(tx, planId, gewaehlt, name, umriss);
}

/** IDA-542: schiebt Fächer in eine Tasche oder mit `null` zurück ans Fahrzeug; der neue Name des ersten kommt zurück. */
export function faecherVerschieben(tx: Tx, ziel: Ziel, namen: readonly string[], tasche: string | null): string {
  const { planId, gewaehlt } = faecherImPlan(tx, ziel, namen);
  const t = tasche === null ? null : faecherVonPlan(tx, planId).find((f) => f.umriss && gleichesFach(f.name, tasche));
  if (t === undefined) throw new FachFehler("Diese Tasche gibt es nicht mehr. Lade die Seite neu.");
  faecherUmhaengen(tx, planId, gewaehlt, t?.id ?? null);
  return faecherVonPlan(tx, planId).find((f) => f.id === gewaehlt[0]!.id)!.name;
}

export function tascheWeg(tx: Tx, ziel: Ziel, name: string): void {
  const { planId, fach } = fachImPlan(tx, ziel, name);
  tascheAufloesen(tx, planId, fach);
}

export function tascheZeichnen(tx: Tx, ziel: Ziel, name: string, umriss: TaschenUmriss | EigenerUmriss): void {
  tascheUmriss(tx, fachImPlan(tx, ziel, name).fach, umriss);
}

/**
 * Löscht ein Fach. Material hat immer ein Fach, deshalb muss es vorher heraus; Geräte, Flaschen und
 * Plomben verlieren nur ihr Fach und stehen dann unter „Ohne Fach". Eine Tasche geht mit allen
 * ihren Fächern.
 */
export function fachLoeschen(tx: Tx, ziel: Ziel, name: string): void {
  const { planId, fach } = fachImPlan(tx, ziel, name);
  if (fach.umriss) {
    for (const f of faecherVonPlan(tx, planId)) if (f.tasche === fach.name && !f.umriss) fachLoeschen(tx, ziel, f.name);
  }
  const einheiten = einheitenAufPlaenen(tx, [planId]);
  const voll = einheiten.filter((id) => sollVon(tx, id).some((z) => !z.entfernt && gleichesFach(z.fachLabel, fach.name)));
  const vorlagen = tx.select().from(fahrzeugTemplates).all()
    .filter((t) => t.fachplanId === planId || (ziel.art === "vorlage" && t.id === ziel.id))
    .filter((t) => tpVon(tx, t.id).some((p) => gleichesFach(p.fachLabel, fach.name)));
  const woanders = voll.find((id) => id !== ziel.id);
  if (voll.includes(ziel.id) || vorlagen.some((t) => t.id === ziel.id)) {
    throw new FachFehler(`In „${fach.name}“ liegt noch Material. Verschieb es zuerst.`);
  }
  if (woanders) throw new FachFehler(`In „${fach.name}“ liegt auf ${einheitVon(tx, woanders).name} noch Material.`);
  if (vorlagen[0]) throw new FachFehler(`In „${fach.name}“ steht in der Vorlage ${vorlagen[0].name} noch Material.`);
  for (const id of einheiten) {
    for (const t of [geraete, bzGeraete, o2Flaschen, plomben] as const) {
      const tabelle = t as unknown as typeof geraete;
      for (const z of tx.select().from(tabelle).where(eq(tabelle.lagerortId, id)).all()) {
        if (gleichesFach(z.fachLabel, fach.name)) tx.update(tabelle).set({ fachLabel: null }).where(eq(tabelle.id, z.id)).run();
      }
    }
  }
  tx.delete(faecher).where(eq(faecher.id, fach.id)).run();
}

export function kastenSetzen(tx: Tx, ziel: Ziel, name: string, kasten: Kasten): void {
  const { fach } = fachImPlan(tx, ziel, name);
  tx.update(faecher).set(kastenKlemmen(kasten)).where(eq(faecher.id, fach.id)).run();
}

export function umrissSetzen(tx: Tx, ziel: Ziel, umriss: Umriss): void {
  const planId = planSichern(tx, ziel);
  // Die Vorgabe hängt nicht am Umriss; wer ihn wechselt, behält jeden Kasten.
  tx.update(fachplaene).set({ umriss }).where(eq(fachplaene.id, planId)).run();
}

/** Die Fächer in der neuen Folge; `namen` ist der ganze Plan. */
export function faecherOrdnen(tx: Tx, ziel: Ziel, namen: string[]): void {
  const planId = planSichern(tx, ziel);
  const je = new Map(faecherVonPlan(tx, planId).map((f) => [fachSchluessel(f.name), f.id]));
  const ids = namen.map((n) => je.get(fachSchluessel(n)) ?? "");
  if (!vollstaendigeReihenfolge([...je.values()], ids)) throw new FachFehler(REIHENFOLGE_VERALTET);
  ids.forEach((id, i) => tx.update(faecher).set({ schritt: i + 1 }).where(eq(faecher.id, id)).run());
  schritteFesthalten(tx, planId);
}

/** Macht aus dem gemeinsamen Plan einen eigenen dieser Einheit, mit denselben Fächern und Kästen. */
export function eigenerPlanAusGemeinsamem(tx: Tx, einheitId: string): void {
  const e = einheitVon(tx, einheitId);
  const planId = planSichern(tx, { art: "einheit", id: einheitId });
  const plan = tx.select().from(fachplaene).where(eq(fachplaene.id, planId)).get()!;
  if (plan.einheitId === einheitId) return;
  // Ein früherer eigener Plan, der nicht mehr gilt, weicht dem neuen.
  const alt = tx.select({ id: fachplaene.id }).from(fachplaene).where(eq(fachplaene.einheitId, einheitId)).get();
  if (alt) {
    tx.delete(faecher).where(eq(faecher.fachplanId, alt.id)).run();
    tx.delete(fachplaene).where(eq(fachplaene.id, alt.id)).run();
  }
  const neu = legePlanAn(tx, { name: e.name, einheitId, umriss: umrissVon(tx, planId), faecher: planKopie(faecherVonPlan(tx, planId)) });
  tx.update(lagerorte).set({ fachplanId: neu }).where(eq(lagerorte.id, einheitId)).run();
}

/* ---------- Soll ---------- */

/** Was an einer Zeile der Vorlage gleichen muss, damit sie keine Abweichung ist. */
const wieVorlage = (z: Pick<SollRow, "fachLabel" | "artikelId" | "soll" | "sollMax" | "immerZaehlen">, tp: TpRow): boolean =>
  gleichesFach(z.fachLabel, tp.fachLabel) && z.artikelId === tp.artikelId && z.soll === tp.soll
  && sollMaxNorm(z.soll, z.sollMax) === sollMaxNorm(tp.soll, tp.sollMax) && z.immerZaehlen === tp.immerZaehlen;

/** Schreibt eine Zeile der Einheit; weicht sie danach nicht mehr von der Vorlage ab, folgt sie ihr wieder. */
function schreibeSoll(tx: Tx, z: SollRow, neu: Partial<SollRow>): void {
  const danach = { ...z, ...neu };
  const tp = z.templatePositionId
    ? tx.select().from(templatePositionen).where(eq(templatePositionen.id, z.templatePositionId)).get()
    : undefined;
  tx.update(sollPositionen).set({ ...neu, ueberschrieben: tp ? !wieVorlage(danach, tp) : false })
    .where(eq(sollPositionen.id, z.id)).run();
}

export type SollWerte = { soll?: number; sollMax?: number | null; immerZaehlen?: boolean };

export function sollAendern(tx: Tx, ziel: Ziel, id: string, w: SollWerte): void {
  const normal = (alt: { soll: number; sollMax: number | null }) => ({
    ...w, sollMax: sollMaxNorm(w.soll ?? alt.soll, w.sollMax === undefined ? alt.sollMax : w.sollMax),
  });
  if (ziel.art === "einheit") {
    const z = sollVon(tx, ziel.id).find((x) => x.id === id);
    if (!z || z.entfernt) throw new FachFehler(VERALTET);
    schreibeSoll(tx, z, normal(z));
  } else {
    const p = tpVon(tx, ziel.id).find((x) => x.id === id);
    if (!p) throw new FachFehler(VERALTET);
    tx.update(templatePositionen).set(normal(p)).where(eq(templatePositionen.id, id)).run();
  }
}

/** Die Schreibweise des Fachs, wie sie im Plan steht; ein fremder Name ist ein Fehler. */
function fachName(tx: Tx, ziel: Ziel, name: string): string {
  return fachImPlan(tx, ziel, name).fach.name;
}

/** Legt einen Artikel mit Soll 1 in ein Fach. Was hier gestrichen war, kommt mit dem Soll der Vorlage zurück. */
export function sollDazu(tx: Tx, ziel: Ziel, fach: string, artikelId: string): string {
  const a = tx.select({ name: artikel.name }).from(artikel).where(and(eq(artikel.id, artikelId), eq(artikel.aktiv, true))).get();
  if (!a) throw new FachFehler("Diesen Artikel gibt es nicht mehr. Lade die Seite neu.");
  const f = fachName(tx, ziel, fach);
  const schonDa = new FachFehler(`${a.name} liegt schon in „${f}“.`);
  const id = newId();
  if (ziel.art === "vorlage") {
    const im = tpVon(tx, ziel.id).filter((p) => gleichesFach(p.fachLabel, f));
    if (im.some((p) => p.artikelId === artikelId)) throw schonDa;
    tx.insert(templatePositionen).values({ id, templateId: ziel.id, fachLabel: f, artikelId, soll: 1, sort: naechsteSortierung(im.map((p) => p.sort)) }).run();
    return id;
  }
  const im = sollVon(tx, ziel.id).filter((z) => gleichesFach(z.fachLabel, f));
  const da = im.find((z) => z.artikelId === artikelId);
  if (da && !da.entfernt) throw schonDa;
  if (da) {
    schreibeSoll(tx, da, { entfernt: false });
    return da.id;
  }
  tx.insert(sollPositionen).values({ id, fahrzeugId: ziel.id, fachLabel: f, artikelId, soll: 1, sort: naechsteSortierung(im.map((z) => z.sort)) }).run();
  return id;
}

/** Ein Artikel, den es noch nicht gibt: nur der Name; Platz und Mindestbestand trägt das Lager nach. */
export function artikelAnlegen(tx: Tx, name: string): string {
  const n = name.trim();
  const gibtEs = tx.select({ id: artikel.id, name: artikel.name, aktiv: artikel.aktiv }).from(artikel).all()
    .find((a) => a.name.trim().toLocaleLowerCase("de") === n.toLocaleLowerCase("de"));
  if (gibtEs?.aktiv) return gibtEs.id;
  if (gibtEs) throw new FachFehler(`„${gibtEs.name}“ gibt es schon, ist aber deaktiviert.`);
  const id = newId();
  tx.insert(artikel).values({ id, name: n, einheit: "Stk.", fach: "–", createdAt: new Date() }).run();
  return id;
}

export function sollStreichen(tx: Tx, ziel: Ziel, id: string): void {
  if (ziel.art === "einheit") {
    const z = sollVon(tx, ziel.id).find((x) => x.id === id);
    if (!z) throw new FachFehler(VERALTET);
    entferneSollPosition(tx, id);
  } else {
    if (!tpVon(tx, ziel.id).some((p) => p.id === id)) throw new FachFehler(VERALTET);
    entferneVorlagenPosition(tx, id);
  }
}

/**
 * Nimmt eine Position aus der Vorlage und damit von jeder Einheit, die ihr folgt. Wer dort
 * abgewichen ist, behält seine Zeile als eigene.
 */
export function entferneVorlagenPosition(tx: Tx, id: string): void {
  for (const row of tx.select().from(sollPositionen).where(eq(sollPositionen.templatePositionId, id)).all()) {
    if (row.ueberschrieben && !row.entfernt) {
      tx.update(sollPositionen).set({ templatePositionId: null, ueberschrieben: false }).where(eq(sollPositionen.id, row.id)).run();
    } else {
      tx.delete(sollPositionen).where(eq(sollPositionen.id, row.id)).run();
    }
    bereinigeVerfallOhneAktivesSoll(tx, row.fahrzeugId, row.artikelId);
  }
  tx.delete(templatePositionen).where(eq(templatePositionen.id, id)).run();
}

/** Ein Schritt höher oder tiefer im Fach. An der Einheit nur, wo keine Zeile aus der Vorlage kommt. */
export function sollOrdnen(tx: Tx, ziel: Ziel, ids: string[]): void {
  if (ziel.art === "einheit") {
    const je = new Map(sollVon(tx, ziel.id).map((z) => [z.id, z]));
    const erste = je.get(ids[0] ?? "");
    const im = erste ? [...je.values()].filter((z) => gleichesFach(z.fachLabel, erste.fachLabel) && !z.entfernt) : [];
    if (!vollstaendigeReihenfolge(im.map((z) => z.id), ids)) throw new FachFehler(REIHENFOLGE_VERALTET);
    if (im.some((z) => z.templatePositionId)) throw new FachFehler("Die Reihenfolge in diesem Fach kommt aus der Vorlage.");
    ids.forEach((id, i) => tx.update(sollPositionen).set({ sort: i + 1 }).where(eq(sollPositionen.id, id)).run());
    return;
  }
  const alle = tpVon(tx, ziel.id);
  const erste = alle.find((p) => p.id === ids[0]);
  const im = erste ? alle.filter((p) => gleichesFach(p.fachLabel, erste.fachLabel)) : [];
  if (!vollstaendigeReihenfolge(im.map((p) => p.id), ids)) throw new FachFehler(REIHENFOLGE_VERALTET);
  ids.forEach((id, i) => {
    tx.update(templatePositionen).set({ sort: i + 1 }).where(eq(templatePositionen.id, id)).run();
    // Wie `templatePositionenOrdnen`: die Folge ist keine Mengenänderung und gilt gleich überall.
    tx.update(sollPositionen).set({ sort: i + 1 }).where(eq(sollPositionen.templatePositionId, id)).run();
  });
}

/* ---------- Verschieben ---------- */

/**
 * Legt Dinge in ein Fach des Ziels. Geräte, BZ-Geräte und Flaschen dürfen von überall kommen;
 * Material und Plomben gehören schon hierher. `fach: null` heißt „ohne Fach", das gibt es für
 * Material nicht.
 */
export function legeInFach(tx: Tx, ziel: Ziel, dinge: { art: DingArt; id: string }[], fach: string | null): { umgesetzt: boolean } {
  const f = fach === null ? null : fachName(tx, ziel, fach);
  let umgesetzt = false;
  for (const d of dinge) {
    if (d.art === "soll") {
      if (f === null) throw new FachFehler("Material braucht ein Fach.");
      const zeilen = ziel.art === "einheit" ? sollVon(tx, ziel.id).filter((z) => !z.entfernt) : tpVon(tx, ziel.id);
      const z = zeilen.find((x) => x.id === d.id);
      if (!z) throw new FachFehler(VERALTET);
      if (gleichesFach(z.fachLabel, f)) continue;
      const im = zeilen.filter((x) => gleichesFach(x.fachLabel, f));
      if (im.some((x) => x.artikelId === z.artikelId)) {
        const name = tx.select({ n: artikel.name }).from(artikel).where(eq(artikel.id, z.artikelId)).get()?.n ?? "Das";
        throw new FachFehler(`${name} liegt schon in „${f}“.`);
      }
      const sort = naechsteSortierung(im.map((x) => x.sort));
      if (ziel.art === "einheit") schreibeSoll(tx, z as SollRow, { fachLabel: f, sort });
      else tx.update(templatePositionen).set({ fachLabel: f, sort }).where(eq(templatePositionen.id, z.id)).run();
      continue;
    }
    if (ziel.art === "vorlage") throw new FachFehler("In einer Vorlage steht nur Material.");
    if (d.art === "plombe") {
      const r = tx.update(plomben).set({ fachLabel: f }).where(and(eq(plomben.id, d.id), eq(plomben.lagerortId, ziel.id))).run();
      if (r.changes === 0) throw new FachFehler(VERALTET);
      continue;
    }
    const t = (d.art === "geraet" ? geraete : d.art === "bz" ? bzGeraete : o2Flaschen) as unknown as typeof geraete;
    const g = tx.select({ aktiv: t.aktiv, ort: t.lagerortId }).from(t).where(eq(t.id, d.id)).get();
    if (!g || !g.aktiv) throw new FachFehler(VERALTET);
    if (g.ort !== ziel.id) {
      if (istEntnahmebox(ziel.id) || !einheitVon(tx, ziel.id).aktiv) throw new FachFehler("Auf diese Einheit kommt nichts mehr, sie ist außer Dienst.");
      umgesetzt = true;
    }
    tx.update(t).set({ lagerortId: ziel.id, fachLabel: f }).where(eq(t.id, d.id)).run();
  }
  return { umgesetzt };
}

/* ---------- Vorlage und Einheit ---------- */

/** Eine Position der Vorlage auf eine Einheit, auch gegen eine Abweichung dort. */
function setzeWieVorlage(tx: Tx, einheitId: string, tp: TpRow): void {
  const werte = {
    fachLabel: tp.fachLabel, sort: tp.sort, artikelId: tp.artikelId, soll: tp.soll, sollMax: tp.sollMax,
    immerZaehlen: tp.immerZaehlen, templatePositionId: tp.id, ueberschrieben: false, entfernt: false,
  };
  const row = sollVon(tx, einheitId).find((z) => z.templatePositionId === tp.id);
  if (row) tx.update(sollPositionen).set(werte).where(eq(sollPositionen.id, row.id)).run();
  else tx.insert(sollPositionen).values({ id: newId(), fahrzeugId: einheitId, ...werte }).run();
  if (row && row.artikelId !== tp.artikelId) bereinigeVerfallOhneAktivesSoll(tx, einheitId, row.artikelId);
}

/** Nimmt die Abweichungen einer Einheit zurück; mit `nur` allein diese Position der Vorlage. */
export function angleichen(tx: Tx, einheitId: string, nur?: string): void {
  const e = einheitVon(tx, einheitId);
  if (!e.templateId) throw new FachFehler("Diese Einheit hat keine Vorlage.");
  const tps = tpVon(tx, e.templateId).filter((tp) => !nur || tp.id === nur);
  if (nur && tps.length === 0) throw new FachFehler(VERALTET);
  for (const tp of tps) setzeWieVorlage(tx, einheitId, tp);
  if (!nur) syncFahrzeugTemplate(tx, einheitId);
}

/** Jede Einheit der Vorlage bekommt deren Stand; was dort bewusst anders ist, bleibt. */
export function aufAlleUebertragen(tx: Tx, templateId: string): void {
  vorlageVon(tx, templateId);
  for (const id of einheitenDerVorlage(tx, templateId)) syncFahrzeugTemplate(tx, id);
}

/** Einheiten nutzen ab jetzt diese Vorlage; wer noch keinen Fachplan hat, bekommt ihren gleich mit. */
export function verbinden(tx: Tx, templateId: string, einheiten: readonly string[]): void {
  vorlageVon(tx, templateId);
  const planId = planDerVorlage(tx, templateId);
  for (const id of einheiten) {
    const e = einheitVon(tx, id);
    tx.update(lagerorte).set({ templateId, ...(e.fachplanId || !planId ? {} : { fachplanId: planId }) }).where(eq(lagerorte.id, id)).run();
    syncFahrzeugTemplate(tx, id);
  }
}

/**
 * „FÜR ALLE": macht die Abweichungen dieser Zeilen zur Regel. Die Vorlage übernimmt den Stand der
 * Einheit, und jede andere Einheit, die an dieser Stelle der Vorlage folgt, zieht mit. Wer dort
 * bewusst abweicht, bleibt, wie er ist. `sollIds` sind Zeilen der Einheit, auch gestrichene.
 */
export function fuerAlle(tx: Tx, einheitId: string, sollIds: string[]): void {
  const e = einheitVon(tx, einheitId);
  if (!e.templateId) throw new FachFehler("Diese Einheit hat keine Vorlage.");
  const andere = einheitenDerVorlage(tx, e.templateId).filter((id) => id !== einheitId);
  for (const id of sollIds) {
    const z = sollVon(tx, einheitId).find((x) => x.id === id);
    if (!z) throw new FachFehler(VERALTET);
    if (z.entfernt) {
      if (z.templatePositionId) entferneVorlagenPosition(tx, z.templatePositionId);
      continue;
    }
    const werte = { fachLabel: z.fachLabel, artikelId: z.artikelId, soll: z.soll, sollMax: z.sollMax, immerZaehlen: z.immerZaehlen };
    let tpId = z.templatePositionId;
    if (tpId) {
      tx.update(templatePositionen).set({ ...werte, sort: z.sort }).where(eq(templatePositionen.id, tpId)).run();
    } else {
      const im = tpVon(tx, e.templateId).filter((p) => gleichesFach(p.fachLabel, z.fachLabel));
      const gibtEs = im.find((p) => p.artikelId === z.artikelId);
      tpId = gibtEs?.id ?? newId();
      if (gibtEs) tx.update(templatePositionen).set(werte).where(eq(templatePositionen.id, tpId)).run();
      else tx.insert(templatePositionen).values({ id: tpId, templateId: e.templateId, ...werte, sort: naechsteSortierung(im.map((p) => p.sort)) }).run();
    }
    tx.update(sollPositionen).set({ templatePositionId: tpId, ueberschrieben: false }).where(eq(sollPositionen.id, z.id)).run();
    const tp = tx.select().from(templatePositionen).where(eq(templatePositionen.id, tpId)).get()!;
    for (const ort of andere) {
      const dort = sollVon(tx, ort);
      const verbunden = dort.find((x) => x.templatePositionId === tp.id);
      if (verbunden) {
        if (!verbunden.ueberschrieben && !verbunden.entfernt) setzeWieVorlage(tx, ort, tp);
        continue;
      }
      // Liegt der Artikel dort schon als eigene Zeile im selben Fach, wird sie verbunden statt verdoppelt.
      const eigene = dort.find((x) => !x.templatePositionId && x.artikelId === tp.artikelId && gleichesFach(x.fachLabel, tp.fachLabel));
      if (eigene) {
        tx.update(sollPositionen).set({ templatePositionId: tp.id, ueberschrieben: !wieVorlage(eigene, tp) }).where(eq(sollPositionen.id, eigene.id)).run();
      } else setzeWieVorlage(tx, ort, tp);
    }
  }
}

export function hatVorlage(tx: Tx, einheitId: string): boolean {
  return einheitVon(tx, einheitId).templateId !== null;
}

/** Zeilen der Einheit, die von ihrer Vorlage abweichen und sich „für alle" übernehmen ließen. */
export function abweichendeZeilen(tx: Tx, einheitId: string, ids?: string[]): string[] {
  const tps = new Map(tx.select().from(templatePositionen).all().map((p) => [p.id, p]));
  return sollVon(tx, einheitId).filter((z) => !ids || ids.includes(z.id)).filter((z) => {
    const tp = z.templatePositionId ? tps.get(z.templatePositionId) : undefined;
    return tp ? z.entfernt || !wieVorlage(z, tp) : true;
  }).map((z) => z.id);
}

export { wieVorlage };
