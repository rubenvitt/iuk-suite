/**
 * DIE LESEPFADE DER GERÄTEWARTUNG (IDA-312). Seiten, Telefon, „Was steht an“ und Push lesen hierüber; die
 * Fristen rechnet allein `fristen.ts`.
 *
 * `gruppen` ist überall die Liste der Gruppen, deren Geräte die aufrufende Person sehen soll — `null` heißt
 * alle (Telefonansicht, Geräteliste für Prüfende, Push vor dem Filtern je Person).
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { WartungDb } from "../_db/client";
import { art, artPruefart, checkpunkt, eintrag, eintragSchritt, entnahme, entnahmePosition, geraet, geraetPruefart, geraetSchritt, gruppe, inhalt, mangel, pruefart, startfrist, unterlage } from "../_db/schema";
import { ladeVerwalter } from "./personen";
import { fristStand, naechsteFrist, vergleicheStaende, zustandAus, type Anlass, type Ereignis, type LetzteErledigung } from "./fristen";
import { tagInZone } from "./heute";
import { geltende, pruefplan, type Abweichung, type PlanPruefart, type PlanPunkt, type PruefartZeile } from "./pruefplan";
import { eigeneStaende, geraetSchritte, type PlanSchritt, type SchrittAbweichung } from "./wartungsplan";
import type { ArtDTO, BekannteOrte, EintragDTO, EntnahmeDTO, FristZeile, GeraetZeile, GruppeDTO, InhaltDTO, MangelDTO, PruefartDTO, UnterlageDTO } from "./typen";

type Leser = Pick<WartungDb, "select">;

export function ladeGruppen(db: Leser): GruppeDTO[] {
  const zahl = new Map(
    db.select({ id: geraet.gruppeId, n: sql<number>`count(*)` }).from(geraet).where(eq(geraet.aktiv, true))
      .groupBy(geraet.gruppeId).all().map((z) => [z.id, z.n]),
  );
  const verwalter = ladeVerwalter(db);
  return db.select().from(gruppe).orderBy(asc(gruppe.position), asc(gruppe.name)).all()
    .map((g) => ({ id: g.id, name: g.name, verwalter: verwalter.get(g.id) ?? [], geraete: zahl.get(g.id) ?? 0 }));
}

/** Der Katalog der Prüfungen, die jemand anderes macht (IDA-368), in seiner Reihenfolge. */
export function ladeKatalog(db: Leser): PruefartZeile[] {
  return db.select({ id: pruefart.id, name: pruefart.name, wer: pruefart.wer, monate: pruefart.monate, stunden: pruefart.stunden, position: pruefart.position })
    .from(pruefart).where(ne(pruefart.wer, "intern")).orderBy(asc(pruefart.position), asc(pruefart.name)).all() as PruefartZeile[];
}

function gruppiert<Z, W>(zeilen: readonly Z[], schluessel: (z: Z) => string, wert: (z: Z) => W): Map<string, W[]> {
  const ergebnis = new Map<string, W[]>();
  for (const z of zeilen) {
    const k = schluessel(z);
    const l = ergebnis.get(k);
    if (l) l.push(wert(z));
    else ergebnis.set(k, [wert(z)]);
  }
  return ergebnis;
}

/** Je Wartungsplan die fremden Prüfungen, die seine Geräte von sich aus haben. */
export function pruefungenJeArt(db: Leser): Map<string, PlanPruefart[]> {
  return gruppiert(db.select().from(artPruefart).all(), (z) => z.artId, (z) => ({ pruefartId: z.pruefartId, monate: z.monate, stunden: z.stunden }));
}

function abweichungenJeGeraet(db: Leser, geraetIds: readonly string[]): Map<string, Abweichung[]> {
  if (geraetIds.length === 0) return new Map();
  return gruppiert(db.select().from(geraetPruefart).where(inArray(geraetPruefart.geraetId, [...geraetIds])).all(),
    (z) => z.geraetId, (z) => ({ pruefartId: z.pruefartId, an: z.an, monate: z.monate, stunden: z.stunden }));
}

const alsSchritt = (z: typeof checkpunkt.$inferSelect): PlanSchritt =>
  ({ id: z.id, text: z.text, hinweis: z.hinweis, monate: z.monate, stunden: z.stunden, anlass: z.anlass, seit: z.seit });

/** Die Schritte der Wartungspläne (`art_id`), ohne die eigenen der Geräte. */
export function schritteJeArt(db: Leser): Map<string, PlanSchritt[]> {
  return gruppiert(db.select().from(checkpunkt).where(and(eq(checkpunkt.aktiv, true), isNull(checkpunkt.geraetId))).orderBy(asc(checkpunkt.position)).all(), (z) => z.artId, alsSchritt);
}

/** Die eigenen Schritte einzelner Geräte. */
export function eigeneSchritte(db: Leser, geraetIds: readonly string[]): Map<string, PlanSchritt[]> {
  if (geraetIds.length === 0) return new Map();
  return gruppiert(db.select().from(checkpunkt).where(and(eq(checkpunkt.aktiv, true), inArray(checkpunkt.geraetId, [...geraetIds]))).orderBy(asc(checkpunkt.position)).all(),
    (z) => z.geraetId!, alsSchritt);
}

export function schrittAbweichungen(db: Leser, geraetIds: readonly string[]): Map<string, SchrittAbweichung[]> {
  if (geraetIds.length === 0) return new Map();
  return gruppiert(db.select().from(geraetSchritt).where(inArray(geraetSchritt.geraetId, [...geraetIds])).all(),
    (z) => z.geraetId, (z) => ({ schrittId: z.checkpunktId, an: z.an, monate: z.monate, stunden: z.stunden, seit: z.seit }));
}

/** Die fremden Prüfungen eines Geräts: was der Plan mitbringt und wo das Gerät abweicht (`_lib/pruefplan.ts`). */
export function ladePruefplan(db: Leser, g: { id: string; artId: string }): PlanPunkt[] {
  return pruefplan(ladeKatalog(db), pruefungenJeArt(db).get(g.artId) ?? [], abweichungenJeGeraet(db, [g.id]).get(g.id) ?? []);
}

/** Der Katalog mit den Wartungsplänen und der Zahl der aktiven Geräte, an denen jede Prüfung gilt. */
export function ladePruefarten(db: Leser): PruefartDTO[] {
  const katalog = ladeKatalog(db);
  const jeArt = pruefungenJeArt(db);
  const geraete = db.select({ id: geraet.id, artId: geraet.artId }).from(geraet).where(eq(geraet.aktiv, true)).all();
  const ab = abweichungenJeGeraet(db, geraete.map((g) => g.id));
  const zahl = new Map<string, number>();
  for (const g of geraete) {
    for (const v of geltende(pruefplan(katalog, jeArt.get(g.artId) ?? [], ab.get(g.id) ?? []))) zahl.set(v.id, (zahl.get(v.id) ?? 0) + 1);
  }
  return katalog.map((p) => ({
    ...p,
    arten: [...jeArt].filter(([, l]) => l.some((x) => x.pruefartId === p.id)).map(([artId]) => artId),
    geraete: zahl.get(p.id) ?? 0,
  }));
}

/** Die Wartungspläne. */
export function ladeArten(db: Leser): ArtDTO[] {
  const jeArt = pruefungenJeArt(db);
  const reihe = new Map(ladeKatalog(db).map((p, i) => [p.id, i]));
  const schritte = schritteJeArt(db);
  const zahl = new Map(
    db.select({ id: geraet.artId, n: sql<number>`count(*)` }).from(geraet).where(eq(geraet.aktiv, true))
      .groupBy(geraet.artId).all().map((z) => [z.id, z.n]),
  );
  return db.select().from(art).orderBy(asc(art.position), asc(art.name)).all().map((a) => ({
    id: a.id,
    name: a.name,
    einzahl: a.einzahl,
    ikone: a.ikone,
    stundenPflicht: a.stundenPflicht,
    kiste: a.kiste,
    schritte: schritte.get(a.id) ?? [],
    pruefungen: [...(jeArt.get(a.id) ?? [])].filter((p) => reihe.has(p.pruefartId)).sort((x, y) => reihe.get(x.pruefartId)! - reihe.get(y.pruefartId)!),
    geraete: zahl.get(a.id) ?? 0,
    stand: a.aktualisiertAm,
  }));
}

/** Je Gerät und Schritt die jüngste Erledigung (`eintrag_schritt`), wie `letzteErledigungen`. */
function letzteSchritte(db: Leser, geraetIds: readonly string[]): Map<string, LetzteErledigung> {
  const ergebnis = new Map<string, LetzteErledigung>();
  if (geraetIds.length === 0) return ergebnis;
  const zeilen = db.select({ g: eintrag.geraetId, s: eintragSchritt.checkpunktId, am: eintrag.am, stunden: eintrag.stunden, zeit: eintrag.angelegtAm })
    .from(eintragSchritt).innerJoin(eintrag, eq(eintrag.id, eintragSchritt.eintragId))
    .where(inArray(eintrag.geraetId, [...geraetIds]))
    .orderBy(desc(eintrag.am), desc(eintrag.angelegtAm)).all();
  for (const z of zeilen) {
    const k = `${z.g}|${z.s}`;
    if (!ergebnis.has(k)) ergebnis.set(k, { am: z.am, stunden: z.stunden, zeit: z.zeit });
  }
  return ergebnis;
}

/** Je Gerät und fremder Prüfung die jüngste Erledigung. */
function letzteErledigungen(db: Leser, geraetIds: readonly string[]): Map<string, LetzteErledigung> {
  const ergebnis = new Map<string, LetzteErledigung>();
  if (geraetIds.length === 0) return ergebnis;
  const zeilen = db.select({ g: eintrag.geraetId, f: eintrag.pruefartId, am: eintrag.am, stunden: eintrag.stunden, zeit: eintrag.angelegtAm })
    .from(eintrag)
    .where(and(inArray(eintrag.geraetId, [...geraetIds]), isNotNull(eintrag.pruefartId), inArray(eintrag.typ, ["pruefung", "erledigt"])))
    .orderBy(desc(eintrag.am), desc(eintrag.angelegtAm))
    .all();
  for (const z of zeilen) {
    const schluessel = `${z.g}|${z.f}`;
    const bisher = ergebnis.get(schluessel);
    // Stand ist die jüngste nach Datum, am selben Tag die zuletzt erfasste; `zeit` gehört zu genau diesem Eintrag,
    // denn gegen einen Anlass müssen Tag und Erfassung derselben Erledigung danach liegen.
    if (!bisher) ergebnis.set(schluessel, { am: z.am, stunden: z.stunden, zeit: z.zeit });
  }
  return ergebnis;
}

/** Je Gerät, wann es zuletzt eingesetzt wurde und zurückkam (IDA-369), und was davon zuletzt war. */
function letzteAnlaesse(db: Leser, geraetIds: readonly string[]): Map<string, { einsatz: Ereignis | null; rueckkehr: Ereignis | null; zuletzt: Anlass | null }> {
  const ergebnis = new Map<string, { einsatz: Ereignis | null; rueckkehr: Ereignis | null; zuletzt: Anlass | null }>();
  if (geraetIds.length === 0) return ergebnis;
  const zeilen = db.select({ g: eintrag.geraetId, typ: eintrag.typ, am: eintrag.am, zeit: eintrag.angelegtAm }).from(eintrag)
    .where(and(inArray(eintrag.geraetId, [...geraetIds]), inArray(eintrag.typ, ["einsatz", "rueckkehr"])))
    .orderBy(desc(eintrag.angelegtAm))
    .all();
  for (const z of zeilen) {
    const typ = z.typ as Anlass;
    const e = ergebnis.get(z.g) ?? { einsatz: null, rueckkehr: null, zuletzt: typ };
    if (!e[typ]) e[typ] = { am: z.am, zeit: z.zeit };
    ergebnis.set(z.g, e);
  }
  return ergebnis;
}

/** Hat das Gerät Einträge, Mängel oder Entnahmen — dann bleibt die Akte als Nachweis ausgemustert stehen. */
export function hatVerlauf(db: Leser, geraetId: string): boolean {
  return [eintrag, mangel, entnahme].some((t) => db.select({ id: t.id }).from(t).where(eq(t.geraetId, geraetId)).limit(1).get() !== undefined);
}

/** Ob der Knopf „Akte endgültig löschen“ erscheint: ausgemustert und ohne Verlauf. */
export function darfEndgueltigLoeschen(db: Leser, id: string): boolean {
  const g = db.select({ aktiv: geraet.aktiv, lagerbuchId: geraet.lagerbuchId }).from(geraet).where(eq(geraet.id, id)).get();
  return g !== undefined && !g.aktiv && g.lagerbuchId === null && !hatVerlauf(db, id);
}

export interface GeraeteFilter {
  gruppen: readonly string[] | null;
  heute: string;
  /** Auch ausgemusterte (nur die Akte eines einzelnen Geräts). */
  ausgemustert?: boolean;
  ids?: readonly string[];
}

export function ladeGeraete(db: Leser, filter: GeraeteFilter): GeraetZeile[] {
  if (filter.gruppen && filter.gruppen.length === 0) return [];
  const bedingungen = [
    filter.ausgemustert ? undefined : eq(geraet.aktiv, true),
    filter.gruppen ? inArray(geraet.gruppeId, [...filter.gruppen]) : undefined,
    filter.ids ? inArray(geraet.id, [...filter.ids]) : undefined,
  ].filter((b) => b !== undefined);
  const zeilen = db.select({ g: geraet, gruppeName: gruppe.name, artEinzahl: art.einzahl, ikone: art.ikone, stundenPflicht: art.stundenPflicht, kiste: art.kiste })
    .from(geraet)
    .innerJoin(gruppe, eq(gruppe.id, geraet.gruppeId))
    .innerJoin(art, eq(art.id, geraet.artId))
    .where(bedingungen.length ? and(...bedingungen) : undefined)
    .orderBy(asc(geraet.name))
    .all();
  if (zeilen.length === 0) return [];
  const ids = zeilen.map((z) => z.g.id);
  const katalog = ladeKatalog(db);
  const jeArt = pruefungenJeArt(db);
  const abweichungen = abweichungenJeGeraet(db, ids);
  const planSchritte = schritteJeArt(db);
  const eigene = eigeneSchritte(db, ids);
  const schrittAb = schrittAbweichungen(db, ids);
  const getan = letzteSchritte(db, ids);
  const letzte = letzteErledigungen(db, ids);
  const starts = new Map(db.select().from(startfrist).where(inArray(startfrist.geraetId, ids)).all()
    .map((z) => [`${z.geraetId}|${z.pruefartId}`, z.faelligAm]));
  const unterwegs = new Set(db.select({ g: entnahme.geraetId }).from(entnahme)
    .where(and(inArray(entnahme.geraetId, ids), isNull(entnahme.zurueckAm))).all().map((z) => z.g));
  const anlaesse = letzteAnlaesse(db, ids);
  const offen = db.select({ g: mangel.geraetId, einsatzbereit: mangel.einsatzbereit, fehlt: mangel.fehlt, inhaltId: mangel.inhaltId }).from(mangel)
    .where(and(inArray(mangel.geraetId, ids), isNull(mangel.behobenAm))).all();

  return zeilen.map(({ g, gruppeName, artEinzahl, ikone, stundenPflicht, kiste }) => {
    const plan = pruefplan(katalog, jeArt.get(g.artId) ?? [], abweichungen.get(g.id) ?? []);
    const anlass = anlaesse.get(g.id) ?? null;
    const schritte = geraetSchritte(
      planSchritte.get(g.artId) ?? [], eigene.get(g.id) ?? [], schrittAb.get(g.id) ?? [],
      (s) => getan.get(`${g.id}|${s}`) ?? null,
      { start: g.planSeit ?? tagInZone(g.angelegtAm), stunden: g.stunden, heute: filter.heute, anlaesse: anlass },
    );
    const staende = [
      ...eigeneStaende(schritte, kiste, filter.heute),
      ...geltende(plan).map((v) => fristStand(v, letzte.get(`${g.id}|${v.id}`) ?? null, g.stunden, filter.heute, starts.get(`${g.id}|${v.id}`) ?? null)),
    ];
    const offeneHier = offen.filter((m) => m.g === g.id);
    return {
      id: g.id, name: g.name, hersteller: g.hersteller, typ: g.typ, seriennr: g.seriennr, hiorgId: g.hiorgId,
      gruppeId: g.gruppeId, gruppeName, artId: g.artId, artEinzahl, ikone, stundenPflicht, kiste,
      ortArt: g.ortArt, ort: g.ort, fahrzeugId: g.fahrzeugId, fach: g.fach, ausLagerbuch: g.lagerbuchId !== null, stunden: g.stunden, hinweise: g.hinweise, pruefanleitung: g.pruefanleitung, aktiv: g.aktiv,
      zustand: zustandAus(offeneHier), kurz: g.kurz, schritte, plan, staende, naechste: naechsteFrist(staende), offeneMaengel: offeneHier.length,
      imEinsatz: anlass?.zuletzt === "einsatz",
      // Nur Positionen, die noch auf der Liste stehen: ein Mangel zu einer entfernten Position bleibt offen,
      // lässt sich aber durch Durchzählen nicht mehr beheben.
      fehlend: kiste ? offeneHier.filter((m) => m.fehlt && m.inhaltId !== null).length : 0,
      unterwegs: unterwegs.has(g.id),
    };
  });
}

/** Die Inhaltsliste einer Materialkiste in ihrer Reihenfolge (IDA-335). */
export function ladeInhalt(db: Leser, geraetId: string): InhaltDTO[] {
  return db.select({ id: inhalt.id, text: inhalt.text, soll: inhalt.soll, bemerkung: inhalt.bemerkung }).from(inhalt)
    .where(eq(inhalt.geraetId, geraetId)).orderBy(asc(inhalt.position)).all();
}

export function ladeGeraet(db: Leser, id: string, heute: string): GeraetZeile | null {
  return ladeGeraete(db, { gruppen: null, heute, ausgemustert: true, ids: [id] })[0] ?? null;
}

/** Fristen (je Gerät eine für die Wartung und eine je fremder Prüfung), die nicht im Plan sind — überfällig zuerst. */
export function faelligeFristen(geraete: readonly GeraetZeile[]): FristZeile[] {
  return geraete
    .flatMap((g) => g.staende.filter((f) => f.stufe !== "ok")
      .map((f) => ({ geraet: { id: g.id, name: g.name, ort: g.ort, gruppeName: g.gruppeName }, frist: f })))
    .sort((a, b) => vergleicheStaende(a.frist, b.frist) || a.geraet.name.localeCompare(b.geraet.name, "de"));
}

function antworten(json: string | null): EintragDTO["antworten"] {
  if (!json) return null;
  try {
    const wert = JSON.parse(json) as unknown;
    return Array.isArray(wert) ? wert.filter((a): a is { text: string; ok: boolean; spaeter?: boolean } => typeof a?.text === "string" && typeof a?.ok === "boolean") : null;
  } catch {
    return null;
  }
}

export interface VerlaufFilter {
  gruppen: readonly string[] | null;
  geraetId?: string;
  /** Nur Prüfungen und eingetragene Erledigungen. */
  nurFristen?: boolean;
  grenze?: number;
}

export function ladeVerlauf(db: Leser, filter: VerlaufFilter): EintragDTO[] {
  if (filter.gruppen && filter.gruppen.length === 0) return [];
  const bedingungen = [
    filter.geraetId ? eq(eintrag.geraetId, filter.geraetId) : undefined,
    filter.gruppen ? inArray(geraet.gruppeId, [...filter.gruppen]) : undefined,
    filter.nurFristen ? inArray(eintrag.typ, ["pruefung", "erledigt"]) : undefined,
  ].filter((b) => b !== undefined);
  return db.select({ e: eintrag, geraetName: geraet.name }).from(eintrag)
    .innerJoin(geraet, eq(geraet.id, eintrag.geraetId))
    .where(bedingungen.length ? and(...bedingungen) : undefined)
    .orderBy(desc(eintrag.am), desc(eintrag.angelegtAm))
    .limit(filter.grenze ?? 500)
    .all()
    .map(({ e, geraetName }) => ({
      id: e.id, geraetId: e.geraetId, geraetName, typ: e.typ, titel: e.titel, am: e.am, stunden: e.stunden,
      wer: e.wer, notiz: e.notiz, ergebnis: e.ergebnis, antworten: antworten(e.antworten), maengel: e.maengel,
    }));
}

export interface MaengelFilter {
  gruppen: readonly string[] | null;
  geraetId?: string;
  offen: boolean;
  grenze?: number;
}

export function ladeMaengel(db: Leser, filter: MaengelFilter): MangelDTO[] {
  if (filter.gruppen && filter.gruppen.length === 0) return [];
  const bedingungen = [
    filter.offen ? isNull(mangel.behobenAm) : isNotNull(mangel.behobenAm),
    filter.geraetId ? eq(mangel.geraetId, filter.geraetId) : undefined,
    filter.gruppen ? inArray(geraet.gruppeId, [...filter.gruppen]) : undefined,
  ].filter((b) => b !== undefined);
  return db.select({ m: mangel, geraetName: geraet.name, ort: geraet.ort, gruppeName: gruppe.name }).from(mangel)
    .innerJoin(geraet, eq(geraet.id, mangel.geraetId))
    .innerJoin(gruppe, eq(gruppe.id, geraet.gruppeId))
    .where(and(...bedingungen))
    .orderBy(filter.offen ? desc(mangel.gemeldetAm) : desc(mangel.behobenAm))
    .limit(filter.grenze ?? 500)
    .all()
    .map(({ m, geraetName, ort, gruppeName }) => ({
      id: m.id, geraetId: m.geraetId, geraetName, ort, gruppeName, text: m.text, foto: m.foto,
      einsatzbereit: m.einsatzbereit, gemeldetAm: m.gemeldetAm, gemeldetVon: m.gemeldetVon,
      behobenAm: m.behobenAm, behobenVon: m.behobenVon,
    }));
}

/** Ein einzelner Mangel mit der Gruppe seines Geräts — für Foto-Route und „Behoben“. */
export function ladeMangel(db: Leser, id: string): { id: string; geraetId: string; gruppeId: string; foto: boolean; behobenAm: number | null } | null {
  return db.select({ id: mangel.id, geraetId: mangel.geraetId, gruppeId: geraet.gruppeId, foto: mangel.foto, behobenAm: mangel.behobenAm })
    .from(mangel).innerJoin(geraet, eq(geraet.id, mangel.geraetId)).where(eq(mangel.id, id)).get() ?? null;
}

/**
 * Standorte und Fahrzeuge, die schon vorkommen — Vorschläge im Formular. Fahrzeuge mit Verweis fehlen hier:
 * sie kommen aus der Fahrzeugverwaltung (IDA-342).
 */
export function bekannteOrte(db: Pick<WartungDb, "selectDistinct">): BekannteOrte {
  const zeilen = db.selectDistinct({ ort: geraet.ort, ortArt: geraet.ortArt }).from(geraet)
    .where(isNull(geraet.fahrzeugId)).orderBy(asc(geraet.ort)).all();
  return {
    lager: zeilen.filter((z) => z.ortArt === "lager").map((z) => z.ort),
    fahrzeug: zeilen.filter((z) => z.ortArt === "fahrzeug").map((z) => z.ort),
  };
}

/** Die letzten Entnahmen einer Kiste, auch geschlossene (IDA-372), jüngste zuerst. */
export function ladeEntnahmen(db: Leser, geraetId: string, grenze = 20): EntnahmeDTO[] {
  const kopf = db.select().from(entnahme).where(eq(entnahme.geraetId, geraetId)).orderBy(desc(entnahme.entnommenAm), desc(entnahme.id)).limit(grenze).all();
  if (kopf.length === 0) return [];
  const pos = db.select().from(entnahmePosition).where(inArray(entnahmePosition.entnahmeId, kopf.map((e) => e.id))).all();
  return kopf.map((e) => ({
    id: e.id, wer: e.wer, zweck: e.zweck, ganz: e.ganz, seit: e.entnommenAm, zurueckAm: e.zurueckAm, zurueckWer: e.zurueckWer,
    positionen: pos.filter((p) => p.entnahmeId === e.id).map((p) => `${p.menge} × ${p.text}`),
  }));
}

/**
 * Seit wann und bei wem ein Gerät im Einsatz ist (IDA-369): der letzte Vermerk, wenn er `einsatz` ist, sonst null.
 * Mit Namen, also nur für die App; nicht an `GeraetZeile`, denn die gibt der MCP-Server heraus.
 */
export function ladeEinsatz(db: Leser, geraetId: string): { seit: number; wer: string } | null {
  const z = db.select({ typ: eintrag.typ, seit: eintrag.angelegtAm, wer: eintrag.wer }).from(eintrag)
    .where(and(eq(eintrag.geraetId, geraetId), inArray(eintrag.typ, ["einsatz", "rueckkehr"])))
    .orderBy(desc(eintrag.angelegtAm)).limit(1).get();
  return z?.typ === "einsatz" ? { seit: z.seit, wer: z.wer } : null;
}

/** Die Unterlagen eines Geräts in ihrer Reihenfolge (IDA-300). */
export function ladeUnterlagen(db: Leser, geraetId: string): UnterlageDTO[] {
  return db.select({ id: unterlage.id, titel: unterlage.titel, typ: unterlage.typ, bytes: unterlage.bytes }).from(unterlage)
    .where(eq(unterlage.geraetId, geraetId)).orderBy(asc(unterlage.position), asc(unterlage.angelegtAm)).all();
}

/** Eine Unterlage samt Gerät — für die Auslieferung und das Entfernen; die Gruppe kommt aus der Datenbank (IDOR). */
export function ladeUnterlage(db: Leser, id: string): { id: string; geraetId: string; gruppeId: string; aktiv: boolean; titel: string; typ: "pdf" | "bild" } | null {
  return db.select({ id: unterlage.id, geraetId: unterlage.geraetId, gruppeId: geraet.gruppeId, aktiv: geraet.aktiv, titel: unterlage.titel, typ: unterlage.typ })
    .from(unterlage).innerJoin(geraet, eq(geraet.id, unterlage.geraetId)).where(eq(unterlage.id, id)).get() ?? null;
}
