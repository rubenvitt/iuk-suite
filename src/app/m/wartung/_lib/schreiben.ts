/**
 * DIE SCHREIBPFADE DER GERÄTEWARTUNG (IDA-312). Rechte prüfen die Actions und Routen davor (`_lib/zugang.ts`);
 * hier stehen die fachlichen Regeln: was zusammen geschrieben wird und was abgelehnt wird.
 *
 * Erwartbare Ablehnungen werfen `Abgelehnt` mit einem Satz für den Bildschirm; alles andere ist ein Fehler.
 */
import { and, asc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import type { z } from "zod";
import type { WartungDb, WartungSchreiber } from "../_db/client";
import { art, artPruefart, checkpunkt, eintrag, eintragSchritt, entnahme, geraet, geraetPruefart, geraetSchritt, gruppe, inhalt, mangel, pruefart, unterlage, verwalter } from "../_db/schema";
import { zeitFormat } from "@/core/zeit";
import { ganzeSchliessen, SCHON_ZURUECK } from "./ausleihe";
import { hatOffeneEntnahme, unterwegsStand } from "./unterwegs";
import { hatVerlauf, ladeGeraet, ladePruefplan } from "./daten";
import type { Anlass } from "./fristen";
import { geltende, type Takt } from "./pruefplan";
import { freieAdresse } from "./kurz";
import { START } from "./startbestand";
import { VORLAGEN } from "./vorlagen";
import { umfang, wartungAmGeraet } from "./wartungsplan";
import {
  artIkone, UNTERLAGEN_MAX, type ErledigtEingabe, type GeraetEingabe, type GeraetNeuEingabe, type geraetPlanEingabe, type GruppeEingabe, type InhaltEingabe,
  type planEingabe, type PruefartEingabe, type PruefungEingabe,
} from "./eingabe";

type Plan = z.output<typeof planEingabe>;
type GeraetPlan = z.output<typeof geraetPlanEingabe>;
type Schritte = Plan["schritte"];

export class Abgelehnt extends Error {
  constructor(text: string, readonly feld?: string) {
    super(text);
  }
}

export const neueId = (): string => randomUUID();

export const UNGUELTIG = "Die Angaben sind unvollständig. Bitte die Seite neu laden.";
const TAG_MONAT = zeitFormat("de-DE", { day: "2-digit", month: "2-digit" });

export interface Kontext {
  jetzt: number;
  heute: string;
  wer: string;
}

export function aktivesGeraet(db: WartungSchreiber, id: string) {
  const g = db.select().from(geraet).where(eq(geraet.id, id)).get();
  if (!g || !g.aktiv) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
  return g;
}

export const STUNDEN_KORRIGIERT = "Betriebsstunden korrigiert";

function pruefeStunden(neu: number | null, alt: number | null): void {
  if (neu !== null && alt !== null && neu < alt) {
    throw new Abgelehnt(`Kleiner als der letzte Stand (${alt} h). Bitte noch einmal ablesen.`, "stunden");
  }
}

// ---------------------------------------------------------------- Gruppen

export function gruppeSpeichern(db: WartungDb, id: string | null, e: GruppeEingabe, jetzt: number): string {
  if (id) {
    const r = db.update(gruppe).set({ name: e.name, aktualisiertAm: jetzt }).where(eq(gruppe.id, id)).run();
    if (r.changes === 0) throw new Abgelehnt("Diese Gruppe gibt es nicht mehr.");
    return id;
  }
  const neu = neueId();
  const position = db.select({ n: sql<number>`coalesce(max(position), -1) + 1` }).from(gruppe).get()?.n ?? 0;
  db.insert(gruppe).values({ id: neu, name: e.name, position, angelegtAm: jetzt, aktualisiertAm: jetzt }).run();
  return neu;
}

export function gruppeLoeschen(db: WartungDb, id: string): void {
  const n = db.select({ n: sql<number>`count(*)` }).from(geraet).where(eq(geraet.gruppeId, id)).get()?.n ?? 0;
  if (n > 0) throw new Abgelehnt("Zu dieser Gruppe gehören noch Geräte, auch ausgemusterte.");
  db.transaction((tx) => {
    tx.delete(verwalter).where(eq(verwalter.gruppeId, id)).run();
    tx.delete(gruppe).where(eq(gruppe.id, id)).run();
  });
}

// ---------------------------------------------------------------- Wartungspläne (IDA-520)

const PLAN_GEAENDERT = "Der Wartungsplan wurde inzwischen geändert. Bitte die Seite neu laden.";

/**
 * Eine Materialkiste wird durchgezählt: sie braucht einen Schritt nach Monaten (über den kommt eine ganz entnommene
 * zurück, IDA-372) und hat weder Betriebsstunden noch „vor Verwendung“ (beim Entnehmen genügt ein kurzer Blick).
 */
function pruefeKiste(name: string, schritte: readonly { monate: number | null; stunden: number | null; anlass: Anlass | null }[]): void {
  if (!schritte.some((s) => s.monate !== null)) throw new Abgelehnt(`${name}: Wie oft wird die Kiste durchgezählt?`, "schritte");
  if (schritte.some((s) => s.stunden !== null)) throw new Abgelehnt(`${name}: Eine Materialkiste hat keine Betriebsstunden.`, "schritte");
  if (schritte.some((s) => s.anlass === "einsatz")) throw new Abgelehnt(`${name}: Eine Materialkiste hat keine Wartung vor Verwendung.`, "schritte");
}

/** Dasselbe an jeder Kiste mit Abweichungen: was dort übrig bleibt, muss sie noch durchzählen lassen. */
function pruefeKisten(tx: WartungSchreiber, nur: { artId?: string; geraetId?: string }, heute: string): void {
  const l = tx.selectDistinct({ id: geraet.id }).from(geraet).innerJoin(art, eq(art.id, geraet.artId))
    .where(and(eq(art.kiste, true), eq(geraet.aktiv, true), nur.artId ? eq(geraet.artId, nur.artId) : undefined, nur.geraetId ? eq(geraet.id, nur.geraetId) : undefined)).all();
  for (const { id } of l) {
    const g = ladeGeraet(tx, id, heute)!;
    pruefeKiste(g.name, g.schritte.filter((s) => s.an));
  }
}

const gleicherTakt = (a: Takt & { anlass?: Anlass | null }, b: Takt & { anlass?: Anlass | null }) =>
  a.monate === b.monate && a.stunden === b.stunden && (a.anlass ?? null) === (b.anlass ?? null);

/**
 * Bringt die Schritte eines Plans (`geraetId: null`) bzw. die eigenen eines Geräts auf den Stand der Eingabe. Ein
 * neuer Schritt und ein geändertes Intervall zählen ab heute, außer die Eingabe nennt `seit` („Rückgängig“). Ein
 * Schritt, der schon einmal erledigt wurde, wird nur stillgelegt: zurückgeholt hat er seinen Stand noch.
 */
function schritteSchreiben(tx: WartungSchreiber, ziel: { artId: string; geraetId: string | null }, liste: Schritte, heute: string): void {
  const da = new Map((liste.length ? tx.select().from(checkpunkt).where(inArray(checkpunkt.id, liste.map((s) => s.id))).all() : []).map((s) => [s.id, s]));
  liste.forEach((s, position) => {
    const alt = da.get(s.id);
    if (alt && (alt.geraetId !== ziel.geraetId || (!ziel.geraetId && alt.artId !== ziel.artId))) throw new Abgelehnt(UNGUELTIG);
    const seit = s.seit !== undefined ? s.seit : alt && gleicherTakt(alt, s) ? alt.seit : heute;
    const w = { artId: ziel.artId, text: s.text, hinweis: s.hinweis, monate: s.monate, stunden: s.stunden, anlass: s.anlass, seit, position, aktiv: true };
    if (alt) tx.update(checkpunkt).set(w).where(eq(checkpunkt.id, s.id)).run();
    else tx.insert(checkpunkt).values({ id: s.id, geraetId: ziel.geraetId, ...w }).run();
  });
  const behalten = new Set(liste.map((s) => s.id));
  const wo = ziel.geraetId ? eq(checkpunkt.geraetId, ziel.geraetId) : and(eq(checkpunkt.artId, ziel.artId), isNull(checkpunkt.geraetId));
  for (const { id } of tx.select({ id: checkpunkt.id }).from(checkpunkt).where(and(wo, eq(checkpunkt.aktiv, true))).all()) {
    if (behalten.has(id)) continue;
    const gebraucht = tx.select({ x: sql`1` }).from(eintragSchritt).where(eq(eintragSchritt.checkpunktId, id)).limit(1).get()
      ?? tx.select({ x: sql`1` }).from(geraetSchritt).where(eq(geraetSchritt.checkpunktId, id)).limit(1).get();
    if (gebraucht) tx.update(checkpunkt).set({ aktiv: false }).where(eq(checkpunkt.id, id)).run();
    else tx.delete(checkpunkt).where(eq(checkpunkt.id, id)).run();
  }
}

/** Wo eine Prüfung außer in diesem Plan noch gilt. */
function andereMit(tx: WartungSchreiber, pruefartId: string, artId: string | null): string[] {
  return [
    ...tx.select({ name: art.name }).from(artPruefart).innerJoin(art, eq(art.id, artPruefart.artId))
      .where(and(eq(artPruefart.pruefartId, pruefartId), artId ? ne(artPruefart.artId, artId) : undefined)).all(),
    ...tx.select({ name: geraet.name }).from(geraetPruefart).innerJoin(geraet, eq(geraet.id, geraetPruefart.geraetId))
      .where(and(eq(geraetPruefart.pruefartId, pruefartId), eq(geraetPruefart.an, true), artId ? ne(geraet.artId, artId) : undefined)).all(),
  ].map((x) => x.name);
}

/** Die Prüfung im Katalog zu dieser Angabe; gibt es sie nicht, entsteht sie. */
function pruefungImKatalog(tx: WartungSchreiber, p: Plan["pruefungen"][number], artId: string) {
  const katalog = tx.select().from(pruefart).where(ne(pruefart.wer, "intern")).all();
  const da = katalog.find((k) => k.id === p.id);
  if (da) {
    if (da.name !== p.name || da.wer !== p.wer) {
      const andere = andereMit(tx, da.id, artId);
      if (andere.length) throw new Abgelehnt(`„${da.name}“ gibt es auch bei ${andere[0]}. Bitte eine eigene Prüfung hinzufügen.`, "pruefungen");
      tx.update(pruefart).set({ name: p.name, wer: p.wer }).where(eq(pruefart.id, da.id)).run();
    }
    return da;
  }
  const gleich = katalog.find((k) => k.name.trim().toLowerCase() === p.name.toLowerCase());
  if (gleich) return gleich;
  const neu = { id: p.id, name: p.name, wer: p.wer, monate: p.monate, stunden: p.stunden, anlass: null, position: katalog.reduce((n, k) => Math.max(n, k.position + 1), 0) };
  tx.insert(pruefart).values(neu).run();
  return neu;
}

/**
 * Speichert einen ganzen Wartungsplan. `stand` ist der, den man vor sich hatte (`ArtDTO.stand`): hat inzwischen jemand
 * anderes gespeichert, wird abgelehnt. `null` legt einen neuen Plan unter dieser Kennung an (auch „Rückgängig“ nach dem
 * Löschen), `undefined` prüft nicht (MCP). Liefert den neuen Stand.
 */
export function planSpeichern(db: WartungDb, id: string, e: Plan, stand: number | null | undefined, k: Pick<Kontext, "jetzt" | "heute">): number {
  return db.transaction((tx) => planSchreiben(tx, id, e, stand, k));
}

function planSchreiben(tx: WartungSchreiber, id: string, e: Plan, stand: number | null | undefined, k: Pick<Kontext, "jetzt" | "heute">): number {
  const alt = tx.select().from(art).where(eq(art.id, id)).get();
  if (stand === null ? alt : !alt) throw new Abgelehnt(stand === null ? UNGUELTIG : "Diesen Wartungsplan gibt es nicht mehr.");
  if (alt && stand !== undefined && alt.aktualisiertAm !== stand) throw new Abgelehnt(PLAN_GEAENDERT);
  if (e.kiste) pruefeKiste(e.name, e.schritte);
  const neu = Math.max(k.jetzt, (alt?.aktualisiertAm ?? 0) + 1);
  const werte = {
    name: e.name, einzahl: alt && alt.name === e.name ? alt.einzahl : e.name, ikone: artIkone(e.ikone),
    stundenPflicht: e.stundenPflicht, kiste: e.kiste, aktualisiertAm: neu,
  };
  if (alt) {
    // Kiste ↔ Gerät mit Material draußen: die Entnahme ließe sich danach nicht mehr zurücklegen (IDA-372).
    if (alt.kiste !== e.kiste && tx.select({ id: entnahme.id }).from(entnahme).innerJoin(geraet, eq(geraet.id, entnahme.geraetId))
      .where(and(eq(geraet.artId, id), isNull(entnahme.zurueckAm))).get()) {
      throw new Abgelehnt("Erst zurücklegen: Bei einem Gerät mit diesem Plan ist noch etwas unterwegs.", "kiste");
    }
    tx.update(art).set(werte).where(eq(art.id, id)).run();
  } else {
    const position = tx.select({ n: sql<number>`coalesce(max(position), -1) + 1` }).from(art).get()?.n ?? 0;
    tx.insert(art).values({ id, ...werte, position, angelegtAm: k.jetzt }).run();
  }

  schritteSchreiben(tx, { artId: id, geraetId: null }, e.schritte, k.heute);

  const neue = new Map(e.pruefungen.map((p) => {
    const kat = pruefungImKatalog(tx, p, id);
    // Dasselbe Intervall wie im Katalog wird nicht festgeschrieben.
    return [kat.id, gleicherTakt(kat, p) ? { monate: null, stunden: null } : { monate: p.monate, stunden: p.stunden }];
  }));
  const bisher = new Map(tx.select().from(artPruefart).where(eq(artPruefart.artId, id)).all().map((z) => [z.pruefartId, z]));
  for (const pid of bisher.keys()) if (!neue.has(pid)) tx.delete(artPruefart).where(and(eq(artPruefart.artId, id), eq(artPruefart.pruefartId, pid))).run();
  for (const [pruefartId, t] of neue) {
    const b = bisher.get(pruefartId);
    if (!b) tx.insert(artPruefart).values({ artId: id, pruefartId, ...t }).run();
    else if (!gleicherTakt(b, t)) tx.update(artPruefart).set(t).where(and(eq(artPruefart.artId, id), eq(artPruefart.pruefartId, pruefartId))).run();
  }
  if (e.kiste) pruefeKisten(tx, { artId: id }, k.heute);
  return neu;
}

/** Eine Vorlage als eigener Wartungsplan, mit frischen Kennungen. */
export function planAusVorlage(vorlage: string): Plan {
  const v = VORLAGEN.find((x) => x.id === vorlage);
  if (!v) throw new Abgelehnt("Diese Vorlage gibt es nicht.");
  return {
    name: v.name, ikone: v.ikone, stundenPflicht: v.stundenPflicht, kiste: v.kiste,
    schritte: v.schritte.map((s) => ({ ...s, id: neueId() })),
    pruefungen: v.pruefungen.map((p) => ({ ...p, stunden: null, id: neueId() })),
  };
}

export function planLoeschen(db: WartungDb, id: string): void {
  const n = db.select({ n: sql<number>`count(*)` }).from(geraet).where(eq(geraet.artId, id)).get()?.n ?? 0;
  if (n > 0) throw new Abgelehnt("Es gibt noch Geräte mit diesem Wartungsplan, auch ausgemusterte.");
  db.delete(art).where(eq(art.id, id)).run();
}

/** Speichert, wo ein Gerät von seinem Wartungsplan abweicht; ein fehlender Teil der Eingabe bleibt, wie er ist. */
export function geraetPlanSpeichern(db: WartungDb, geraetId: string, e: GeraetPlan, heute: string): void {
  db.transaction((tx) => {
    const g = tx.select().from(geraet).where(eq(geraet.id, geraetId)).get();
    if (!g) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
    if (e.schritte) {
      const plan = new Set(tx.select({ id: checkpunkt.id }).from(checkpunkt).where(and(eq(checkpunkt.artId, g.artId), isNull(checkpunkt.geraetId), eq(checkpunkt.aktiv, true))).all().map((s) => s.id));
      const alt = new Map(tx.select().from(geraetSchritt).where(eq(geraetSchritt.geraetId, geraetId)).all().map((z) => [z.checkpunktId, z]));
      for (const s of e.schritte) if (!plan.has(s.id)) throw new Abgelehnt(PLAN_GEAENDERT);
      const neu = new Map(e.schritte.filter((s) => !s.an || s.eigenes).map((s) => [s.id, s]));
      // Abweichungen zu Schritten, die gerade nicht im Plan stehen, bleiben liegen, bis es sie wieder gibt.
      for (const id of alt.keys()) if (plan.has(id) && !neu.has(id)) tx.delete(geraetSchritt).where(and(eq(geraetSchritt.geraetId, geraetId), eq(geraetSchritt.checkpunktId, id))).run();
      for (const [id, s] of neu) {
        const t = { monate: s.eigenes?.monate ?? null, stunden: s.eigenes?.stunden ?? null };
        const a = alt.get(id);
        const w = { an: s.an, ...t, seit: s.eigenes ? (s.seit !== undefined ? s.seit : a && gleicherTakt(a, t) ? a.seit : heute) : null };
        tx.insert(geraetSchritt).values({ geraetId, checkpunktId: id, ...w }).onConflictDoUpdate({ target: [geraetSchritt.geraetId, geraetSchritt.checkpunktId], set: w }).run();
      }
    }
    if (e.eigene) schritteSchreiben(tx, { artId: g.artId, geraetId }, e.eigene, heute);
    if (e.pruefungen) {
      const katalog = new Set(tx.select({ id: pruefart.id }).from(pruefart).where(ne(pruefart.wer, "intern")).all().map((p) => p.id));
      const standard = new Set(tx.select({ id: artPruefart.pruefartId }).from(artPruefart).where(eq(artPruefart.artId, g.artId)).all().map((z) => z.id));
      tx.delete(geraetPruefart).where(eq(geraetPruefart.geraetId, geraetId)).run();
      for (const p of e.pruefungen) {
        if (!katalog.has(p.id)) throw new Abgelehnt("Diese Prüfung gibt es nicht mehr. Bitte neu laden.");
        const eigenes = p.an ? p.eigenes : null;
        if (p.an === standard.has(p.id) && !eigenes) continue;
        tx.insert(geraetPruefart).values({ geraetId, pruefartId: p.id, an: p.an, monate: eigenes?.monate ?? null, stunden: eigenes?.stunden ?? null }).run();
      }
    }
    pruefeKisten(tx, { geraetId }, heute);
  });
}

// ---------------------------------------------------------------- Prüfungen, die jemand anderes macht (IDA-368)

export function pruefartSpeichern(db: WartungDb, id: string | null, e: PruefartEingabe): string {
  if (id) {
    const r = db.update(pruefart).set(e).where(and(eq(pruefart.id, id), ne(pruefart.wer, "intern"))).run();
    if (r.changes === 0) throw new Abgelehnt("Diese Prüfung gibt es nicht mehr.");
    return id;
  }
  const neu = neueId();
  const position = db.select({ n: sql<number>`coalesce(max(position), -1) + 1` }).from(pruefart).get()?.n ?? 0;
  db.insert(pruefart).values({ id: neu, ...e, position }).run();
  return neu;
}

/** Entfernt die Prüfung aus Katalog, Wartungsplänen und Geräten; der Verlauf behält ihren Namen. */
export function pruefartLoeschen(db: WartungDb, id: string): void {
  db.delete(pruefart).where(eq(pruefart.id, id)).run();
}

// ---------------------------------------------------------------- Geräte

/** Im Lager gibt es kein Fach (IDA-477). */
const mitFach = (e: GeraetEingabe): GeraetEingabe => (e.ortArt === "fahrzeug" ? e : { ...e, fach: "" });

const adresseBelegt = (db: WartungSchreiber, kurz: string, ausser?: string): boolean =>
  !!db.select({ id: geraet.id }).from(geraet).where(and(eq(geraet.kurz, kurz), ausser ? ne(geraet.id, ausser) : undefined)).get();

/** Die Kurzadresse für ein neues Gerät (IDA-520). */
export const neueAdresse = (db: WartungSchreiber, name: string): string | null => freieAdresse(name, (k) => adresseBelegt(db, k));

function pruefeAdresse(db: WartungSchreiber, kurz: string | undefined, id?: string): void {
  if (kurz && adresseBelegt(db, kurz, id)) throw new Abgelehnt("Diese Kurzadresse hat schon ein anderes Gerät. Nimm bitte eine andere.", "kurz");
}

/** Legt ein Gerät an, auf Wunsch zusammen mit dem Wartungsplan aus einer Vorlage. */
export function geraetAnlegen(db: WartungDb, e: GeraetNeuEingabe, k: Pick<Kontext, "jetzt" | "heute">): string {
  return db.transaction((tx) => {
    const { vorlage, artId: gewaehlt, ...g } = e;
    const artId = gewaehlt ?? neueId();
    if (vorlage) planSchreiben(tx, artId, planAusVorlage(vorlage), null, k);
    else if (!tx.select({ id: art.id }).from(art).where(eq(art.id, artId)).get()) throw new Abgelehnt("Diesen Wartungsplan gibt es nicht mehr.", "artId");
    pruefeAdresse(tx, g.kurz);
    const id = neueId();
    tx.insert(geraet).values({ id, ...mitFach({ ...g, artId }), kurz: g.kurz ?? neueAdresse(tx, g.name), aktiv: true, angelegtAm: k.jetzt, aktualisiertAm: k.jetzt }).run();
    return id;
  });
}

/**
 * Das Lagerbuch sperrt sein MTK-Feld, solange es eine Akte gibt: kennt der neue Plan die MTK nicht, gilt sie am Gerät
 * weiter, im Abstand des alten Plans (IDA-559). Was am Gerät schon eingestellt ist, auch eine Abwahl, bleibt.
 */
function behalteMtk(tx: WartungSchreiber, geraetId: string, alterPlan: string, neuerPlan: string): void {
  const mtk = (artId: string) => tx.select().from(artPruefart).where(and(eq(artPruefart.artId, artId), eq(artPruefart.pruefartId, START.pruefart.mtk))).get();
  const bisher = mtk(alterPlan);
  if (!bisher || mtk(neuerPlan)) return;
  tx.insert(geraetPruefart).values({ geraetId, pruefartId: bisher.pruefartId, an: true, monate: bisher.monate, stunden: bisher.stunden }).onConflictDoNothing().run();
}

export function geraetAendern(db: WartungDb, id: string, e: GeraetEingabe, k: Pick<Kontext, "jetzt" | "heute">): void {
  if (!db.select({ id: art.id }).from(art).where(eq(art.id, e.artId)).get()) throw new Abgelehnt("Diesen Wartungsplan gibt es nicht mehr.", "artId");
  db.transaction((tx) => {
    // Eine andere Art würde eine offene Entnahme verwaisen lassen (Kiste ↔ Gerät kehrt den Rückweg um).
    const alt = tx.select({
      artId: geraet.artId, lagerbuchId: geraet.lagerbuchId, name: geraet.name, ortArt: geraet.ortArt, ort: geraet.ort, fahrzeugId: geraet.fahrzeugId, fach: geraet.fach,
      hiorgId: geraet.hiorgId,
    }).from(geraet).where(eq(geraet.id, id)).get();
    if (!alt) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
    const andererPlan = alt.artId !== e.artId;
    if (andererPlan && hatOffeneEntnahme(tx, id)) throw new Abgelehnt("Erst zurücklegen: Es ist noch etwas unterwegs.", "artId");
    pruefeAdresse(tx, e.kurz, id);
    // IDA-477: aus dem Lagerbuch kommen Name, Ort, Fach und HiOrg-ID von dort (`_lib/lagerbuch.ts`), auch über MCP.
    const stamm = alt.lagerbuchId ? { name: alt.name, ortArt: alt.ortArt, ort: alt.ort, fahrzeugId: alt.fahrzeugId, fach: alt.fach, hiorgId: alt.hiorgId } : {};
    tx.update(geraet).set({ ...mitFach(e), ...stamm, ...(andererPlan ? { planSeit: k.heute } : {}), aktualisiertAm: k.jetzt }).where(eq(geraet.id, id)).run();
    if (andererPlan) {
      tx.update(checkpunkt).set({ artId: e.artId }).where(eq(checkpunkt.geraetId, id)).run();
      if (alt.lagerbuchId) behalteMtk(tx, id, alt.artId, e.artId);
      pruefeKisten(tx, { geraetId: id }, k.heute);
    }
  });
}

export function geraetAktiv(db: WartungDb, id: string, aktiv: boolean, k: Pick<Kontext, "jetzt" | "heute">): void {
  db.transaction((tx) => {
    if (!aktiv && hatOffeneEntnahme(tx, id)) throw new Abgelehnt("Erst zurücklegen: Es ist noch etwas unterwegs.");
    tx.update(geraet).set({ aktiv, aktualisiertAm: k.jetzt }).where(eq(geraet.id, id)).run();
    // Während es ausgemustert war, kann sich der Plan geändert haben.
    if (aktiv) pruefeKisten(tx, { geraetId: id }, k.heute);
  });
}

/**
 * Löscht eine ausgemusterte Akte ohne Verlauf endgültig; Inhalt, Prüfplan-Abweichungen und Unterlagen-Zeilen gehen per
 * Cascade mit. Die Dateien der zurückgegebenen Unterlagen räumt der Aufrufer danach weg.
 */
export function geraetLoeschen(db: WartungDb, id: string): { unterlagen: { id: string; typ: "pdf" | "bild" }[] } {
  return db.transaction((tx) => {
    const g = tx.select({ aktiv: geraet.aktiv, lagerbuchId: geraet.lagerbuchId }).from(geraet).where(eq(geraet.id, id)).get();
    if (!g) throw new Abgelehnt("Dieses Gerät gibt es nicht mehr.");
    if (g.aktiv) throw new Abgelehnt("Nur ausgemusterte Akten lassen sich endgültig löschen.");
    // Gelöscht stünde das Gerät wieder unbestätigt da (IDA-559).
    if (g.lagerbuchId) throw new Abgelehnt("Diese Akte kommt aus dem Lagerbuch und bleibt ausgemustert.");
    if (hatVerlauf(tx, id)) throw new Abgelehnt("Diese Akte hat einen Verlauf. Bitte ausgemustert lassen.");
    const unterlagen = tx.select({ id: unterlage.id, typ: unterlage.typ }).from(unterlage).where(eq(unterlage.geraetId, id)).all();
    tx.delete(geraet).where(eq(geraet.id, id)).run();
    return { unterlagen };
  });
}

/** Fingerabdruck einer Inhaltsliste, wie sie angezeigt wurde: wer speichert, schickt ihn mit (IDA-335). */
export function inhaltStand(liste: readonly { id: string; text: string; soll: number; bemerkung: string }[]): string {
  return createHash("sha256").update(JSON.stringify(liste.map((p) => [p.id, p.text, p.soll, p.bemerkung]))).digest("hex").slice(0, 32);
}

/**
 * Ersetzt die Inhaltsliste einer Materialkiste (IDA-335). Bekannte Positionen behalten ihre ID, neue bekommen
 * eine; was fehlt, geht weg. Der Verlauf hält den Text zum Zeitpunkt jeder Prüfung selbst fest. Mit `stand`
 * wird nur gespeichert, wenn die Liste noch so ist wie beim Öffnen — sonst ginge die Änderung eines anderen verloren.
 */
export function inhaltSpeichern(db: WartungDb, geraetId: string, liste: InhaltEingabe, stand?: string): void {
  db.transaction((tx) => {
    const g = aktivesGeraet(tx, geraetId);
    if (!tx.select({ kiste: art.kiste }).from(art).where(eq(art.id, g.artId)).get()?.kiste) {
      throw new Abgelehnt("Nur eine Materialkiste hat eine Inhaltsliste.");
    }
    if (stand !== undefined) {
      const jetzt = tx.select({ id: inhalt.id, text: inhalt.text, soll: inhalt.soll, bemerkung: inhalt.bemerkung }).from(inhalt)
        .where(eq(inhalt.geraetId, geraetId)).orderBy(asc(inhalt.position)).all();
      if (inhaltStand(jetzt) !== stand) throw new Abgelehnt("Die Inhaltsliste wurde inzwischen geändert. Bitte die Seite neu laden.");
    }
    const bestehend = new Map(tx.select({ id: inhalt.id, text: inhalt.text }).from(inhalt).where(eq(inhalt.geraetId, geraetId)).all().map((x) => [x.id, x.text]));
    const behalten = liste.map((p) => p.id).filter((x): x is string => x !== null && bestehend.has(x));
    // Was gerade unterwegs ist, darf weder von der Liste noch unter die Menge, die draußen ist.
    const draussen = unterwegsStand(tx, geraetId).jePosition;
    for (const [pid, text] of bestehend) {
      const n = draussen.get(pid) ?? 0;
      if (n === 0) continue;
      const neu = liste.find((p) => p.id === pid);
      if (!neu) throw new Abgelehnt(`${text} ist gerade unterwegs und kann nicht von der Liste.`);
      if (neu.soll < n) throw new Abgelehnt(`${text}: Es sind gerade ${n} unterwegs.`);
    }
    tx.delete(inhalt).where(behalten.length ? and(eq(inhalt.geraetId, geraetId), notInArray(inhalt.id, behalten)) : eq(inhalt.geraetId, geraetId)).run();
    liste.forEach((p, position) => {
      const w = { text: p.text, soll: p.soll, bemerkung: p.bemerkung, position };
      if (p.id && bestehend.has(p.id)) {
        // Neuer Wortlaut ist eine andere Sache: ein offener Fehlt-Mangel der alten löst sich wie bei einer
        // gelöschten Position von ihr und bleibt offen, statt durch die Zählung der neuen behoben zu werden.
        if (bestehend.get(p.id) !== p.text) tx.update(mangel).set({ inhaltId: null }).where(and(eq(mangel.inhaltId, p.id), isNull(mangel.behobenAm))).run();
        tx.update(inhalt).set(w).where(eq(inhalt.id, p.id)).run();
      } else tx.insert(inhalt).values({ id: neueId(), geraetId, ...w }).run();
    });
  });
}

// ---------------------------------------------------------------- Unterlagen (IDA-300)

/** Trägt eine schon abgelegte Datei am Gerät ein, hinten an. */
export function unterlageAnlegen(
  db: WartungDb, geraetId: string, u: { id: string; titel: string; typ: "pdf" | "bild"; bytes: number }, k: Pick<Kontext, "jetzt" | "wer">,
): void {
  db.transaction((tx) => {
    aktivesGeraet(tx, geraetId);
    const n = tx.select({ n: sql<number>`count(*)`, p: sql<number>`coalesce(max(position), -1) + 1` }).from(unterlage)
      .where(eq(unterlage.geraetId, geraetId)).get();
    if ((n?.n ?? 0) >= UNTERLAGEN_MAX) throw new Abgelehnt(`Ein Gerät kann höchstens ${UNTERLAGEN_MAX} Unterlagen haben. Lösch zuerst eine.`);
    tx.insert(unterlage).values({ ...u, geraetId, position: n?.p ?? 0, angelegtAm: k.jetzt, angelegtVon: k.wer }).run();
  });
}

/** Entfernt den Eintrag; die Datei räumt der Aufrufer danach weg. */
export function unterlageLoeschen(db: WartungDb, id: string): void {
  db.delete(unterlage).where(eq(unterlage.id, id)).run();
}

/** Eine Stelle nach oben oder unten. */
export function unterlageVerschieben(db: WartungDb, id: string, richtung: -1 | 1): void {
  db.transaction((tx) => {
    const u = tx.select({ geraetId: unterlage.geraetId }).from(unterlage).where(eq(unterlage.id, id)).get();
    if (!u) throw new Abgelehnt("Diese Unterlage gibt es nicht mehr.");
    const reihe = tx.select({ id: unterlage.id }).from(unterlage).where(eq(unterlage.geraetId, u.geraetId))
      .orderBy(asc(unterlage.position), asc(unterlage.angelegtAm)).all().map((r) => r.id);
    const i = reihe.indexOf(id);
    const j = i + richtung;
    if (j < 0 || j >= reihe.length) return;
    [reihe[i], reihe[j]] = [reihe[j], reihe[i]];
    reihe.forEach((uid, position) => tx.update(unterlage).set({ position }).where(eq(unterlage.id, uid)).run());
  });
}

/** Eine Prüfung, die jemand anderes gemacht hat, von der Verwaltung eingetragen. */
export function erledigtEintragen(db: WartungDb, geraetId: string, e: ErledigtEingabe, k: Kontext): void {
  db.transaction((tx) => {
    const g = aktivesGeraet(tx, geraetId);
    const f = geltende(ladePruefplan(tx, g)).find((v) => v.id === e.pruefartId);
    if (!f) throw new Abgelehnt("Diese Prüfung gilt für das Gerät nicht mehr.");
    if (e.am > k.heute) throw new Abgelehnt("Das Datum liegt in der Zukunft. Wähl bitte heute oder einen früheren Tag.", "am");
    if (f.stunden && e.stunden === null) throw new Abgelehnt("Trag die Betriebsstunden ein. Diese Prüfung hängt am Stundenintervall.", "stunden");
    tx.insert(eintrag).values({
      id: neueId(), geraetId, typ: "erledigt", pruefartId: f.id, titel: f.name, am: e.am, stunden: e.stunden,
      wer: e.wer || k.wer, notiz: e.notiz, angelegtAm: k.jetzt,
    }).run();
    if (e.stunden !== null && (g.stunden === null || e.stunden > g.stunden)) {
      tx.update(geraet).set({ stunden: e.stunden, aktualisiertAm: k.jetzt }).where(eq(geraet.id, geraetId)).run();
    }
  });
}

/**
 * Den abgelesenen Stand eintragen. `korrektur` (IDA-381) lässt einen kleineren Stand zu — nur für Verwaltende der
 * Gruppe, das prüft `stundenEintragenVorgang`; der Eintrag heißt dann „Betriebsstunden korrigiert“ und nennt den
 * alten Stand in der Notiz.
 */
export function stundenEintragen(db: WartungDb, geraetId: string, stunden: number, k: Kontext, sendung?: string, korrektur = false): void {
  db.transaction((tx) => {
    // IDA-358: dieselbe Sendung schon gebucht (nur die Antwort ging verloren) — VOR `pruefeStunden`, das sonst
    // nichts sähe, was die Wiederholung abweist; eine fremde ID ist ein Eingabefehler.
    if (sendung) {
      const schon = tx.select({ geraetId: eintrag.geraetId, typ: eintrag.typ }).from(eintrag).where(eq(eintrag.id, sendung)).get();
      if (schon) {
        if (schon.geraetId === geraetId && schon.typ === "stunden") return;
        throw new Abgelehnt("Die Angabe kam nicht vollständig an. Bitte noch einmal senden.");
      }
    }
    const g = aktivesGeraet(tx, geraetId);
    const nachUnten = g.stunden !== null && stunden < g.stunden;
    if (!korrektur) pruefeStunden(stunden, g.stunden);
    tx.update(geraet).set({ stunden, aktualisiertAm: k.jetzt }).where(eq(geraet.id, geraetId)).run();
    tx.insert(eintrag).values({
      id: sendung ?? neueId(), geraetId, typ: "stunden", titel: nachUnten ? STUNDEN_KORRIGIERT : "Betriebsstunden abgelesen", am: k.heute, stunden,
      wer: k.wer, notiz: nachUnten ? `Vorher ${g.stunden} h` : "", angelegtAm: k.jetzt,
    }).run();
  });
}

export interface NeuerMangel {
  id: string;
  text: string;
  foto: boolean;
}

/** Mangel direkt am Gerät, ohne Prüfung. */
export function mangelMelden(db: WartungDb, geraetId: string, m: NeuerMangel & { einsatzbereit: boolean }, k: Kontext): void {
  db.transaction((tx) => {
    aktivesGeraet(tx, geraetId);
    tx.insert(mangel).values({
      id: m.id, geraetId, text: m.text, foto: m.foto, einsatzbereit: m.einsatzbereit, gemeldetAm: k.jetzt, gemeldetVon: k.wer,
    }).run();
    tx.insert(eintrag).values({
      id: neueId(), geraetId, typ: "mangel", titel: "Mangel gemeldet", am: k.heute, wer: k.wer, notiz: m.text,
      ergebnis: m.einsatzbereit ? "mangel" : "defekt", maengel: 1, angelegtAm: k.jetzt,
    }).run();
  });
}

/**
 * Kam diese Sendung schon an? Geht die Antwort unterwegs verloren, schickt das Telefon dieselbe Prüfung bzw.
 * denselben Mangel mit derselben ID noch einmal; dann steht nichts doppelt da. `fremd`: die ID gehört zu
 * etwas anderem, das wird abgewiesen.
 */
export function schonGesendet(
  db: Pick<WartungDb, "select">,
  was: "pruefung" | "mangel",
  id: string,
  geraetId: string,
): { maengel: number } | "fremd" | null {
  if (was === "mangel") {
    const m = db.select({ geraetId: mangel.geraetId }).from(mangel).where(eq(mangel.id, id)).get();
    if (!m) return null;
    return m.geraetId === geraetId ? { maengel: 1 } : "fremd";
  }
  const e = db.select({ geraetId: eintrag.geraetId, typ: eintrag.typ, maengel: eintrag.maengel }).from(eintrag).where(eq(eintrag.id, id)).get();
  if (!e) return null;
  return e.geraetId === geraetId && e.typ === "pruefung" ? { maengel: e.maengel ?? 0 } : "fremd";
}

/**
 * Die Wartung am Gerät (IDA-520). Je Schritt steht „erledigt“, „Mangel“ oder „Heute nicht“ da; erledigt ist auch ein
 * Schritt mit Mangel, „Heute nicht“ und was fehlt, bleiben fällig. Ein Schritt mit Mangel wird ein Mangel (mit dem Foto,
 * das die Route schon abgelegt hat). „In Ordnung“ geht nur ohne Mangel, und ein schlechteres Ergebnis ohne einzelnen
 * Schritt braucht eine Bemerkung: sie wird dann der Mangel — sonst stünde ein Gerät auf „mit Mangel“, das niemand
 * beheben kann.
 *
 * Eine Materialkiste (IDA-335) wird durchgezählt, Position für Position: „fehlt“ braucht keinen Text, denn die
 * Position sagt schon, was fehlt; der Mangel trägt `fehlt` und die Position und erscheint so in „Was steht an“.
 * Je Position gibt es höchstens einen offenen Fehlt-Mangel, und eine wieder vollständig gezählte behebt ihn. Eine
 * Zählung erledigt alle Schritte der Kiste, auch „nach Benutzung“.
 * Fotos, die so keinem neuen Mangel zugeordnet werden, nennt `ungenutzteFotos`; die Route räumt sie weg.
 */
export function pruefungAbschliessen(
  db: WartungDb,
  geraetId: string,
  p: PruefungEingabe,
  fotos: ReadonlyMap<string, string>,
  k: Kontext,
): { maengel: number; ungenutzteFotos: string[] } {
  return db.transaction((tx) => {
    const g = aktivesGeraet(tx, geraetId);
    const a = tx.select().from(art).where(eq(art.id, g.artId)).get()!;
    const zeile = ladeGeraet(tx, geraetId, k.heute)!;
    const stand = wartungAmGeraet(zeile.staende, p.rueckgabe ? "wartung" : p.art);
    if (!stand) throw new Abgelehnt(p.art ? "Diese Wartung gilt für das Gerät nicht mehr." : "Für dieses Gerät gibt es nichts zu warten.");
    // Alle Schritte dieser Wartung, auch die noch nicht fälligen: wer die Seite länger offen hatte, verliert nichts.
    const moeglich = zeile.schritte.filter((s) => s.an && (a.kiste || s.anlass === stand.vorlage.anlass));
    const antwort = new Map(p.antworten.map((x) => [x.punktId, x]));
    const bekannt = new Set(moeglich.map((s) => s.id));
    if (!a.kiste && p.antworten.some((x) => !bekannt.has(x.punktId))) throw new Abgelehnt("Der Wartungsplan hat sich geändert. Bitte die Wartung neu starten.");
    const punkte = a.kiste
      ? tx.select().from(inhalt).where(eq(inhalt.geraetId, g.id)).orderBy(inhalt.position).all()
        .map((x) => ({ id: x.id, text: x.text, soll: x.soll as number | null, bemerkung: x.bemerkung }))
      : moeglich.filter((s) => antwort.has(s.id)).map((s) => ({ id: s.id, text: s.text, soll: null as number | null, bemerkung: "" }));
    if (a.kiste && punkte.length === 0) throw new Abgelehnt("Die Kiste hat noch keine Inhaltsliste.");
    // IDA-372: unterwegs ist nichts zu zählen. Eine ganz entnommene Kiste wird nur über `rueckgabe` durchgezählt,
    // und zwar gegen den vollen Soll; sonst zählt je Position `soll − unterwegs`.
    const weg = a.kiste ? unterwegsStand(tx, geraetId) : null;
    if (p.rueckgabe && p.rueckgabe !== weg?.ganz?.id) {
      // Ein zweites Telefon, das dieselbe Kiste zurücklegt, kommt zu spät, ist aber nicht ungültig.
      const frueher = tx.select({ id: entnahme.id }).from(entnahme).where(and(eq(entnahme.id, p.rueckgabe), eq(entnahme.geraetId, geraetId))).get();
      throw new Abgelehnt(frueher ? SCHON_ZURUECK : UNGUELTIG);
    }
    if (weg?.ganz && !p.rueckgabe) {
      throw new Abgelehnt(`Die Kiste ist unterwegs seit ${TAG_MONAT.format(weg.ganz.seit)} Durchzählen geht, wenn sie zurück ist.`);
    }
    const unterwegs = (id: string) => (p.rueckgabe ? 0 : weg?.jePosition.get(id) ?? 0);
    const meldung = "Die Inhaltsliste hat sich geändert. Bitte neu durchzählen.";
    if (a.kiste && (antwort.size !== punkte.length || punkte.some((pk) => !antwort.has(pk.id)))) throw new Abgelehnt(meldung);
    // Gezählt wurde gegen Menge, Wortlaut und Bemerkung auf dem Bildschirm; hat sie jemand inzwischen geändert, gilt die Zählung nicht.
    const anders = (pk: (typeof punkte)[number]) => {
      const x = antwort.get(pk.id)!;
      return x.soll !== pk.soll || x.punkt !== pk.text || (x.hinweis ?? "") !== pk.bemerkung;
    };
    if (a.kiste && punkte.some((pk) => anders(pk) || (antwort.get(pk.id)!.unterwegs ?? 0) !== unterwegs(pk.id))) throw new Abgelehnt(meldung);
    if (!a.kiste && a.stundenPflicht && p.stunden === null) throw new Abgelehnt("Betriebsstunden fehlen.", "stunden");
    pruefeStunden(p.stunden, g.stunden);

    const spaeter = (id: string) => !a.kiste && !!antwort.get(id)?.spaeter;
    const erledigt = a.kiste ? moeglich : moeglich.filter((s) => antwort.has(s.id) && !spaeter(s.id));
    if (erledigt.length === 0) throw new Abgelehnt("Mindestens ein Schritt muss erledigt sein.");
    const mitMangel = punkte.filter((pk) => !spaeter(pk.id) && !antwort.get(pk.id)!.ok);
    if (!a.kiste && mitMangel.some((pk) => !antwort.get(pk.id)!.text)) throw new Abgelehnt("Bei jedem Mangel kurz beschreiben, was los ist.");
    if (mitMangel.length > 0 && p.ergebnis === "ok") throw new Abgelehnt("Mit Mangel ist das Ergebnis nicht „In Ordnung“.", "ergebnis");
    if (mitMangel.length === 0 && p.ergebnis !== "ok" && !p.notiz) {
      throw new Abgelehnt("Bitte in der Bemerkung beschreiben, was nicht stimmt.", "notiz");
    }

    // Je Position höchstens ein offener Fehlt-Mangel: fehlt sie wieder, bleibt der alte stehen; ist sie wieder
    // vollständig, ist er behoben.
    const offenFehlt = a.kiste
      ? new Map(tx.select({ id: mangel.id, inhaltId: mangel.inhaltId, text: mangel.text }).from(mangel)
        .where(and(eq(mangel.geraetId, geraetId), eq(mangel.fehlt, true), isNull(mangel.behobenAm))).all()
        .filter((m) => m.inhaltId !== null).map((m) => [m.inhaltId!, m]))
      : new Map<string, { id: string; text: string }>();
    const maengel: (NeuerMangel & { inhaltId: string | null })[] = mitMangel.filter((pk) => !offenFehlt.has(pk.id)).map((pk) => {
      const x = antwort.get(pk.id)!;
      const id = fotos.get(pk.id) ?? neueId();
      const text = a.kiste ? `Fehlt: ${pk.text} (Soll ${pk.soll})${x.text ? ` – ${x.text}` : ""}` : `${pk.text}: ${x.text}`;
      return { id, text, foto: fotos.has(pk.id), inhaltId: a.kiste ? pk.id : null };
    });
    if (mitMangel.length === 0 && p.ergebnis !== "ok") maengel.push({ id: neueId(), text: p.notiz, foto: false, inhaltId: null });
    const nochOffen = mitMangel.filter((pk) => offenFehlt.has(pk.id)).map((pk) => offenFehlt.get(pk.id)!);
    const wiederDa = punkte.filter((pk) => antwort.get(pk.id)!.ok && offenFehlt.has(pk.id)).map((pk) => offenFehlt.get(pk.id)!);

    const was = !a.kiste && !stand.vorlage.anlass ? umfang(erledigt) : "";
    tx.insert(eintrag).values({
      id: p.sendung, geraetId, typ: "pruefung", titel: was ? `${stand.vorlage.name}: ${was}` : stand.vorlage.name,
      am: k.heute, stunden: p.stunden, wer: k.wer, notiz: p.notiz, ergebnis: p.ergebnis,
      antworten: JSON.stringify(punkte.map((pk) => ({
        text: pk.soll === null ? pk.text : `${pk.soll} × ${pk.text}`, ok: antwort.get(pk.id)!.ok, ...(spaeter(pk.id) ? { spaeter: true } : {}),
      }))),
      maengel: maengel.length, angelegtAm: k.jetzt,
    }).run();
    for (const s of erledigt) tx.insert(eintragSchritt).values({ eintragId: p.sendung, checkpunktId: s.id }).run();
    if (p.stunden !== null) tx.update(geraet).set({ stunden: p.stunden, aktualisiertAm: k.jetzt }).where(eq(geraet.id, geraetId)).run();
    for (const m of maengel) {
      tx.insert(mangel).values({
        id: m.id, geraetId, text: m.text, foto: m.foto, einsatzbereit: p.ergebnis !== "defekt", gemeldetAm: k.jetzt, gemeldetVon: k.wer,
        fehlt: m.inhaltId !== null, inhaltId: m.inhaltId,
      }).run();
    }
    // Fehlt eine Position weiter und ist die Kiste jetzt nicht einsatzbereit, gilt das auch für ihren alten Mangel.
    if (p.ergebnis === "defekt") {
      for (const m of nochOffen) {
        tx.update(mangel).set({ einsatzbereit: false, herabgestuftAm: k.jetzt }).where(and(eq(mangel.id, m.id), eq(mangel.einsatzbereit, true))).run();
      }
    }
    // Fehlt sie weiter und gibt es eine neue Angabe dazu („nur noch einer da“), gilt die neue.
    for (const pk of mitMangel) {
      const alt = offenFehlt.get(pk.id);
      const angabe = antwort.get(pk.id)!.text;
      if (alt && angabe) tx.update(mangel).set({ text: `Fehlt: ${pk.text} (Soll ${pk.soll}) – ${angabe}` }).where(eq(mangel.id, alt.id)).run();
    }
    for (const m of wiederDa) {
      tx.update(mangel).set({ behobenAm: k.jetzt, behobenVon: k.wer }).where(eq(mangel.id, m.id)).run();
      tx.insert(eintrag).values({
        id: neueId(), geraetId, typ: "behoben", titel: "Wieder vollständig", am: k.heute, wer: k.wer, notiz: m.text, angelegtAm: k.jetzt,
      }).run();
    }
    // Die Rückkehr trägt denselben Zeitpunkt wie die Zählung und gilt damit als erledigt.
    if (p.rueckgabe) ganzeSchliessen(tx, geraetId, p.rueckgabe, k);
    const genutzt = new Set(maengel.map((m) => m.id));
    return { maengel: maengel.length, ungenutzteFotos: [...fotos.values()].filter((id) => !genutzt.has(id)) };
  });
}

export const ANLASS_TITEL: Record<Anlass, string> = { einsatz: "Eingesetzt", rueckkehr: "Zurück vom Einsatz" };

/**
 * „Wird eingesetzt“ bzw. „Zurück“ (IDA-369): danach sind die Schritte mit diesem Anlass fällig, bis jemand sie abhakt.
 * Steht das Gerät schon so da (doppelt getippt, zwei Telefone), geschieht nichts. Eine Kiste geht stattdessen über
 * Entnehmen und Zurücklegen, die denselben Vermerk schreiben (`anlassSchreiben`); so gibt es je Kiste einen Weg.
 */
export function anlassVermerken(db: WartungDb, geraetId: string, anlass: Anlass, k: Kontext): void {
  db.transaction((tx) => {
    const g = aktivesGeraet(tx, geraetId);
    if (tx.select({ kiste: art.kiste }).from(art).where(eq(art.id, g.artId)).get()?.kiste) throw new Abgelehnt("Kisten meldest du mit „Entnehmen“.");
    anlassSchreiben(tx, geraetId, anlass, k);
  });
}

/** Der Vermerk selbst, in der Transaktion des Aufrufers (auch aus `ausleihe.ts`); doppelt schreibt er nichts. */
export function anlassSchreiben(tx: WartungSchreiber, geraetId: string, anlass: Anlass, k: Kontext): void {
  const zuletzt = tx.select({ typ: eintrag.typ }).from(eintrag)
    .where(and(eq(eintrag.geraetId, geraetId), inArray(eintrag.typ, ["einsatz", "rueckkehr"])))
    .orderBy(sql`${eintrag.angelegtAm} DESC`).limit(1).get();
  if (zuletzt?.typ === anlass || (!zuletzt && anlass === "rueckkehr")) return;
  tx.insert(eintrag).values({ id: neueId(), geraetId, typ: anlass, titel: ANLASS_TITEL[anlass], am: k.heute, wer: k.wer, angelegtAm: k.jetzt }).run();
}

export function mangelBeheben(db: WartungDb, id: string, k: Kontext): void {
  db.transaction((tx) => {
    const m = tx.select().from(mangel).where(and(eq(mangel.id, id), isNull(mangel.behobenAm))).get();
    if (!m) throw new Abgelehnt("Dieser Mangel ist schon behoben.");
    tx.update(mangel).set({ behobenAm: k.jetzt, behobenVon: k.wer }).where(eq(mangel.id, id)).run();
    tx.insert(eintrag).values({
      id: neueId(), geraetId: m.geraetId, typ: "behoben", titel: "Mangel behoben", am: k.heute, wer: k.wer, notiz: m.text, angelegtAm: k.jetzt,
    }).run();
  });
}

// ---------------------------------------------------------------- Sofort-Push

/** Neue „nicht einsatzbereit“-Mängel, noch nicht gepusht, ab `seit` (gemeldet oder später herabgestuft). */
export function ungepushteAusfaelle(db: Pick<WartungDb, "select">, seit: number) {
  return db.select({ id: mangel.id, geraetId: mangel.geraetId, geraetName: geraet.name, ort: geraet.ort, gruppeId: geraet.gruppeId, foto: mangel.foto })
    .from(mangel).innerJoin(geraet, eq(geraet.id, mangel.geraetId))
    .where(and(eq(mangel.einsatzbereit, false), isNull(mangel.gepushtAm), isNull(mangel.behobenAm), sql`coalesce(${mangel.herabgestuftAm}, ${mangel.gemeldetAm}) >= ${seit}`))
    .all();
}

export function vermerkeGepusht(db: WartungDb, ids: readonly string[], jetzt: number): void {
  if (ids.length === 0) return;
  db.update(mangel).set({ gepushtAm: jetzt }).where(inArray(mangel.id, [...ids])).run();
}
