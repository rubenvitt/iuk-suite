/**
 * IDA-441 — FACHPLÄNE LESEN: die Liste für die Verwaltung, ein Plan mit seinen Fächern und die
 * Lagen, nach denen eine Einheit ihren Check sortiert.
 *
 * Kein "use client", kein Icon-Import (Fallen 6 und 7).
 *
 * ⚠️ `lagenFuerEinheit` IST DER EINE WEG ZUR LAGE EINES FACHS. Check, Druckblatt, Soll-Editor und
 * Geräte lesen sie hier; eine zweite Abfrage auf `faecher` an anderer Stelle hätte beim nächsten
 * Umbau (etwa einem Plan je Taschenart) eine andere Antwort.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { fachplaene, faecher, geraete, lagerorte, o2Flaschen, plomben, bzGeraete, sollPositionen } from "../../_db/schema";
import { fachSchluessel, laufwegFolge, lageText, type FachLage, type Lagen, type Seite } from "../domain/laufweg";
import { kastenAusSpalten, mitKasten, type Kasten, type Umriss } from "../domain/grundriss";
import { amFahrzeug, kurzName, nachOrten, standort } from "../domain/taschen";
import { eigenerPlanVorschlaege, type EigenerPlanVorschlag } from "../domain/eigenerPlan";
import type { Leser } from "./bestand";

export type FachZeile = {
  id: string; name: string; seite: Seite; reihenfolge: number; lage: string;
  /** IDA-476: die Stelle im Laufweg; die Liste kommt schon danach sortiert. */
  schritt: number;
  /** IDA-484: der gezogene Kasten auf der Lagekarte, `null` = Vorgabe aus der Seite. */
  kasten: Kasten | null;
  /** IDA-540: gesetzt an einer Tasche; ihre Fächer stehen auf diesem Umriss. */
  umriss: Umriss | null;
  /** IDA-540: die Tasche, zu der das Fach gehört (bei ihr selbst ihr eigener Name), sonst `null`. */
  tasche: string | null;
};

export type FachplanUebersichtZeile = {
  id: string;
  name: string;
  faecher: number;
  /** Die Einheiten auf diesem Plan, nach Namen. */
  einheiten: { id: string; name: string }[];
};

/** Die gemeinsamen Pläne; ein eigener Plan einer Einheit (IDA-484) steht nur an ihr. */
export function fachplanListe(db: Leser): FachplanUebersichtZeile[] {
  const plaene = db.select().from(fachplaene).all().filter((p) => p.einheitId === null);
  const alleFaecher = db.select({ fachplanId: faecher.fachplanId }).from(faecher).all();
  const einheiten = db.select({ id: lagerorte.id, name: lagerorte.name, fachplanId: lagerorte.fachplanId })
    .from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all();
  return plaene
    .map((p) => ({
      id: p.id,
      name: p.name,
      faecher: alleFaecher.filter((f) => f.fachplanId === p.id).length,
      einheiten: einheiten.filter((e) => e.fachplanId === p.id)
        .map((e) => ({ id: e.id, name: e.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
}

/**
 * Die Fächer eines Plans in Laufweg-Folge, Ort für Ort (IDA-540, `nachOrten`). Mit Taschen ist
 * `schritt` die Stelle in dieser Folge: so sortiert jeder, der die Lagen liest, dieselben Abschnitte.
 */
export function faecherVonPlan(db: Leser, fachplanId: string): FachZeile[] {
  return geordnet(db.select().from(faecher).where(eq(faecher.fachplanId, fachplanId))
    .orderBy(asc(faecher.reihenfolge)).all());
}

function geordnet(zeilen: (typeof faecher.$inferSelect)[]): FachZeile[] {
  const namen = new Map(zeilen.map((f) => [f.id, f.name]));
  const lagen: Lagen = new Map(zeilen.map((f) => [fachSchluessel(f.name), f]));
  const sortiert = nachOrten(zeilen
    .map((f) => {
      const tasche = f.umriss ? f.name : f.tascheId ? namen.get(f.tascheId) ?? null : null;
      return {
        id: f.id, name: f.name, seite: f.seite, reihenfolge: f.reihenfolge, schritt: f.schritt,
        lage: lageText({ ...f, tasche }), kasten: kastenAusSpalten(f), umriss: f.umriss, tasche,
      };
    })
    .sort((a, b) => laufwegFolge(lagen)(a.name, b.name)));
  return sortiert.some((f) => f.tasche) ? sortiert.map((f, i) => ({ ...f, schritt: i + 1 })) : sortiert;
}

export type FachplanDetail = {
  id: string;
  name: string;
  faecher: FachZeile[];
  einheiten: { id: string; name: string }[];
  /** IDA-484: gesetzt, wenn das der eigene Plan genau dieser Einheit ist. */
  eigenVon: { id: string; name: string } | null;
  /** IDA-484: die Zeichnung unter der Lagekarte. */
  umriss: Umriss;
};

export function fachplanDetail(db: Leser, id: string): FachplanDetail | null {
  const p = db.select().from(fachplaene).where(eq(fachplaene.id, id)).get();
  if (!p) return null;
  const einheiten = db.select({ id: lagerorte.id, name: lagerorte.name }).from(lagerorte)
    .where(eq(lagerorte.fachplanId, id)).all()
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
  const eigenVon = p.einheitId
    ? db.select({ id: lagerorte.id, name: lagerorte.name }).from(lagerorte).where(eq(lagerorte.id, p.einheitId)).get() ?? null
    : null;
  return { id: p.id, name: p.name, faecher: faecherVonPlan(db, id), einheiten, eigenVon, umriss: p.umriss };
}

/**
 * Die Lagen der Fächer einer Einheit, geschlüsselt nach `fachSchluessel(label)`. Leer, wenn die
 * Einheit keinen Fachplan hat — dann bleibt alles in der natürlichen Folge.
 */
export function lagenFuerEinheit(db: Leser, einheitId: string): Map<string, FachLage> {
  const einheit = db.select({ fachplanId: lagerorte.fachplanId }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  if (!einheit?.fachplanId) return new Map();
  return new Map(faecherVonPlan(db, einheit.fachplanId).map((f) => [fachSchluessel(f.name), {
    seite: f.seite, reihenfolge: f.reihenfolge, schritt: f.schritt, ...(f.tasche ? { tasche: f.tasche } : {}),
  }]));
}

/** Die Lagen als Liste für eine Client-Insel — `lagenAlsListe` in `domain/laufweg.ts`. */
export { lagenAlsListe, lagenAusListe, type LageEintrag } from "../domain/laufweg";

/**
 * Was an einer Einheit ohne Lage ist — die Warnung der Verwaltung. „Ohne Fach" heißt: ein Gerät
 * oder eine Flasche ohne `fach_label` (Altdaten). „Ohne Lage" heißt: ein Label, das im Fachplan
 * der Einheit nicht vorkommt (nur mit Plan; ohne Plan ist nichts verortet und das sagt die Seite
 * selbst).
 */
export type LageWarnungen = {
  fachplan: { id: string; name: string } | null;
  /** Fach-Labels der Einheit, die im Plan fehlen, in natürlicher Folge. */
  ohneLage: string[];
  /** Geräte und Flaschen ohne Fach. */
  ohneFach: { art: "geraet" | "flasche"; id: string; name: string }[];
};

export function lageWarnungen(db: Leser, einheitId: string): LageWarnungen {
  const einheit = db.select({ fachplanId: lagerorte.fachplanId }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  const plan = einheit?.fachplanId
    ? db.select({ id: fachplaene.id, name: fachplaene.name }).from(fachplaene)
      .where(eq(fachplaene.id, einheit.fachplanId)).get() ?? null
    : null;
  const lagen = lagenFuerEinheit(db, einheitId);
  const { labels, g, f } = labelsDerEinheit(db, einheitId);
  const ohneLage = plan
    ? [...new Map(labels.filter((l) => !lagen.has(fachSchluessel(l))).map((l) => [fachSchluessel(l), l])).values()]
      .sort((a, b) => a.localeCompare(b, "de", { numeric: true }))
    : [];
  return {
    fachplan: plan,
    ohneLage,
    ohneFach: [
      ...g.filter((x) => x.fachLabel === null).map((x) => ({ art: "geraet" as const, id: x.id, name: x.name })),
      ...f.filter((x) => x.fachLabel === null).map((x) => ({ art: "flasche" as const, id: x.id, name: x.name })),
    ],
  };
}

/** Jedes Fach-Label, das an der Einheit vorkommt: Soll, Plomben, BZ-Geräte, Geräte, Flaschen. */
function labelsDerEinheit(db: Leser, einheitId: string) {
  const g = db.select().from(geraete).where(eq(geraete.lagerortId, einheitId)).all().filter((x) => x.aktiv);
  const f = db.select().from(o2Flaschen).where(eq(o2Flaschen.lagerortId, einheitId)).all().filter((x) => x.aktiv);
  const labels = [
    ...db.select({ l: sollPositionen.fachLabel, entfernt: sollPositionen.entfernt }).from(sollPositionen)
      .where(eq(sollPositionen.fahrzeugId, einheitId)).all().filter((x) => !x.entfernt).map((x) => x.l),
    ...db.select({ l: plomben.fachLabel, aktiv: plomben.aktiv }).from(plomben)
      .where(eq(plomben.lagerortId, einheitId)).all().filter((x) => x.aktiv).map((x) => x.l),
    ...db.select({ l: bzGeraete.fachLabel, aktiv: bzGeraete.aktiv }).from(bzGeraete)
      .where(eq(bzGeraete.lagerortId, einheitId)).all().filter((x) => x.aktiv).map((x) => x.l),
    ...g.map((x) => x.fachLabel),
    ...f.map((x) => x.fachLabel),
  ].filter((l): l is string => l !== null);
  return { labels, g, f };
}

/**
 * IDA-484 — die Vorschläge für den eigenen Plan einer Einheit (`domain/eigenerPlan.ts`). Kopiert
 * wird vom gemeinsamen Plan, den sie hat, sonst vom Plan, der zu ihrem Typ passt. `null`, wenn die
 * Einheit schon einen eigenen Plan hat oder keine ist.
 */
/** IDA-484: die Zeichnung unter der Lagekarte eines Plans; ohne Plan das lange Fahrzeug. */
export function umrissVon(db: Leser, fachplanId: string | null): Umriss {
  if (!fachplanId) return "lang";
  return db.select({ umriss: fachplaene.umriss }).from(fachplaene).where(eq(fachplaene.id, fachplanId)).get()?.umriss ?? "lang";
}

/**
 * IDA-484: die Lagekarte einer Einheit für den Check — Umriss und Fächer ihres Plans mit Kasten.
 * `null` ohne Plan.
 */
type CheckFach = { name: string; seite: Seite; reihenfolge: number; schritt: number; kasten: Kasten | null; anzeige?: string };
/** IDA-540: eine Tasche im Check. `ort` sagt, wo sie im Fahrzeug steht („innen hinten“). */
export type CheckTasche = { name: string; umriss: Umriss; ort: string | null; faecher: CheckFach[] };

export function grundrissFuerEinheit(db: Leser, einheitId: string): {
  umriss: Umriss; faecher: CheckFach[]; taschen: CheckTasche[];
} | null {
  const einheit = db.select({ fachplanId: lagerorte.fachplanId }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  if (!einheit?.fachplanId) return null;
  const umriss = umrissVon(db, einheit.fachplanId);
  const plan = faecherVonPlan(db, einheit.fachplanId);
  const schlank = (f: FachZeile): CheckFach => ({
    name: f.name, seite: f.seite, reihenfolge: f.reihenfolge, schritt: f.schritt, kasten: f.kasten,
  });
  const aussen = plan.filter(amFahrzeug);
  const kaesten = new Map(mitKasten(aussen).map((f) => [f.id, f.kasten]));
  return {
    umriss,
    faecher: aussen.map(schlank),
    taschen: plan.flatMap((t) => (!t.umriss ? [] : [{
      name: t.name, umriss: t.umriss, ort: standort(kaesten.get(t.id) ?? null, umriss),
      faecher: plan.filter((f) => f.tasche === t.name && !f.umriss)
        .map((f) => ({ ...schlank(f), anzeige: kurzName(f.name, t.name) ?? f.name })),
    }])),
  };
}

export function eigenerPlanVorschlaegeFuerEinheit(
  db: Leser,
  einheitId: string,
  stammTypen: ReadonlyMap<string, string> = new Map(),
): EigenerPlanVorschlag[] | null {
  const einheit = db.select({ name: lagerorte.name, stammId: lagerorte.stammId, typ: lagerorte.typ, fachplanId: lagerorte.fachplanId })
    .from(lagerorte).where(eq(lagerorte.id, einheitId)).get();
  if (!einheit || einheit.typ !== "fahrzeug") return null;
  if (db.select({ id: fachplaene.id }).from(fachplaene).where(eq(fachplaene.einheitId, einheitId)).get()) return null;
  const gemeinsam = fachplanOptionen(db);
  const vorlage = (einheit.fachplanId ? gemeinsam.find((p) => p.id === einheit.fachplanId) : undefined)
    ?? fachplanVorschlag(gemeinsam, typFuerEinheit(einheit, stammTypen));
  return eigenerPlanVorschlaege({
    vorlage: vorlage ? { name: vorlage.name, faecher: faecherVonPlan(db, vorlage.id), umriss: umrissVon(db, vorlage.id) } : null,
    labels: labelsDerEinheit(db, einheitId).labels,
    lagen: lagenFuerEinheit(db, einheitId),
  });
}

/**
 * Die Fach-Labels, die an einer Einheit zur Wahl stehen: die Fächer ihres Plans in Laufweg-Folge,
 * dahinter die Labels ihrer Soll-Bestückung, die im Plan fehlen. Für die Fach-Auswahl an Gerät,
 * Flasche, Plombe und BZ-Gerät.
 */
export function fachAuswahlFuerEinheit(db: Leser, einheitId: string): { wert: string; lage: string | null }[] {
  const einheit = db.select({ fachplanId: lagerorte.fachplanId }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  const imPlan = einheit?.fachplanId ? faecherVonPlan(db, einheit.fachplanId) : [];
  const bekannt = new Set(imPlan.map((f) => fachSchluessel(f.name)));
  const weitere = new Map<string, string>();
  for (const z of db.select({ l: sollPositionen.fachLabel, entfernt: sollPositionen.entfernt })
    .from(sollPositionen).where(eq(sollPositionen.fahrzeugId, einheitId)).all()) {
    if (z.entfernt || bekannt.has(fachSchluessel(z.l))) continue;
    weitere.set(fachSchluessel(z.l), z.l);
  }
  return [
    ...imPlan.map((f) => ({ wert: f.name, lage: f.lage })),
    ...[...weitere.values()].sort((a, b) => a.localeCompare(b, "de", { numeric: true }))
      .map((wert) => ({ wert, lage: null })),
  ];
}

/** IDA-555: die Fächer einer Einheit für den Etikettendruck; `null`, wenn es die Einheit nicht gibt. */
export function fachEtiketten(db: Leser, einheitId: string): { id: string; name: string; faecher: string[] } | null {
  const einheit = db.select({ id: lagerorte.id, name: lagerorte.name, typ: lagerorte.typ }).from(lagerorte)
    .where(eq(lagerorte.id, einheitId)).get();
  if (einheit?.typ !== "fahrzeug") return null;
  return { id: einheit.id, name: einheit.name, faecher: fachAuswahlFuerEinheit(db, einheitId).map((f) => f.wert) };
}

/**
 * Für die Wahl an der Einheit: die gemeinsamen Pläne nach Namen. Mit `einheitId` steht ihr eigener
 * Plan (IDA-484) vorn, die eigenen Pläne anderer Einheiten nie.
 */
export function fachplanOptionen(db: Leser, einheitId?: string): { id: string; name: string; eigen: boolean }[] {
  const alle = db.select({ id: fachplaene.id, name: fachplaene.name, einheitId: fachplaene.einheitId }).from(fachplaene).all();
  const eigen = einheitId ? alle.filter((p) => p.einheitId === einheitId).map((p) => ({ id: p.id, name: p.name, eigen: true })) : [];
  return [...eigen, ...alle.filter((p) => p.einheitId === null).map((p) => ({ id: p.id, name: p.name, eigen: false }))
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }))];
}

/** Die Einheiten auf einem der Pläne — für die Umbenennen-Kaskade. */
export function einheitenAufPlaenen(db: Leser, planIds: string[]): string[] {
  if (planIds.length === 0) return [];
  return db.select({ id: lagerorte.id }).from(lagerorte).where(inArray(lagerorte.fachplanId, planIds)).all()
    .map((e) => e.id);
}

/**
 * Passt ein Plan zum Typ einer Einheit? Der Typ kommt aus der Fahrzeugverwaltung („RTW“); ohne
 * Verweis dorthin das erste Wort des Einheitennamens, denn der Name entsteht dort aus Typ und
 * Funkkenner (`kurzname`). Gleich heißt: derselbe Schlüssel wie am Index, oder der Planname beginnt
 * mit dem Typ und einem Leerzeichen („RTW 2026“).
 */
export function passtZumTyp(planName: string, typ: string | null): boolean {
  if (!typ || typ.trim() === "") return false;
  const p = fachSchluessel(planName);
  const t = fachSchluessel(typ);
  return p === t || p.startsWith(`${t} `);
}

export function typFuerEinheit(einheit: { name: string; stammId: string | null }, stammTypen: ReadonlyMap<string, string>): string | null {
  const ausStamm = einheit.stammId ? stammTypen.get(einheit.stammId) : undefined;
  return ausStamm ?? einheit.name.trim().split(/\s+/)[0] ?? null;
}

/** Der vorgeschlagene Plan einer Einheit, wenn genau einer zum Typ passt. */
export function fachplanVorschlag<P extends { name: string }>(plaene: readonly P[], typ: string | null): P | null {
  const passend = plaene.filter((p) => passtZumTyp(p.name, typ));
  return passend.length === 1 ? passend[0]! : null;
}

/**
 * Die Fach-Labels JEDER Einheit auf einmal, in Laufweg-Folge — dieselbe Antwort wie
 * `fachAuswahlFuerEinheit`, aber mit vier Abfragen statt vier je Einheit. Für die Fach-Auswahl der
 * Standortwahl an Gerät, Flasche und BZ-Gerät. Eine Einheit ohne Plan und ohne Soll fehlt.
 */
export function fachLabelsJeEinheit(db: Leser): Map<string, string[]> {
  const einheiten = db.select({ id: lagerorte.id, fachplanId: lagerorte.fachplanId }).from(lagerorte)
    .where(eq(lagerorte.typ, "fahrzeug")).all();
  const roh = Map.groupBy(db.select().from(faecher).all(), (f) => f.fachplanId);
  const jePlan = new Map([...roh].map(([id, zeilen]) => [id, geordnet(zeilen)]));
  const sollJeEinheit = new Map<string, string[]>();
  for (const z of db.select({ id: sollPositionen.fahrzeugId, l: sollPositionen.fachLabel, entfernt: sollPositionen.entfernt })
    .from(sollPositionen).all()) {
    if (z.entfernt) continue;
    const liste = sollJeEinheit.get(z.id) ?? [];
    liste.push(z.l);
    sollJeEinheit.set(z.id, liste);
  }
  const aus = new Map<string, string[]>();
  for (const e of einheiten) {
    const planFaecher = e.fachplanId ? jePlan.get(e.fachplanId) ?? [] : [];
    const lagen: Lagen = new Map(planFaecher.map((f) => [fachSchluessel(f.name), f]));
    const gesehen = new Map<string, string>();
    for (const l of [...planFaecher.map((f) => f.name), ...(sollJeEinheit.get(e.id) ?? [])]) {
      if (!gesehen.has(fachSchluessel(l))) gesehen.set(fachSchluessel(l), l);
    }
    if (gesehen.size > 0) aus.set(e.id, [...gesehen.values()].sort(laufwegFolge(lagen)));
  }
  return aus;
}
