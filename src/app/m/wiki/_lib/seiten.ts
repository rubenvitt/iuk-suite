/**
 * Bausteine für Seiten und Bereiche ohne Rechteprüfung: Abbilder der Zeilen, freie Slugs, Seitenbaum. Geprüft wird
 * in `vorgaenge.ts`; wer hier direkt schreibt, umgeht die Rechte.
 */
import { and, eq, isNull, ne } from "drizzle-orm";
import type { WikiDb } from "../_db/client";
import { bereiche, seiten } from "../_db/schema";
import { slugAus } from "./eingabe";
import type { SeiteDTO, SeiteKurzDTO, SeitenKnoten } from "./typen";

export type SeiteZeile = typeof seiten.$inferSelect;
export type BereichZeile = typeof bereiche.$inferSelect;

export function seiteKurz(s: SeiteZeile): SeiteKurzDTO {
  return { id: s.id, bereichId: s.bereichId, elternId: s.elternId, titel: s.titel, slug: s.slug, sortierung: s.sortierung, geaendertAm: s.geaendertAm };
}

export function seiteVoll(s: SeiteZeile): SeiteDTO {
  return { ...seiteKurz(s), inhalt: s.inhalt, revision: s.revision, angelegtAm: s.angelegtAm, geaendertVonName: s.geaendertVonName, geloeschtAm: s.geloeschtAm };
}

export function ladeSeite(db: WikiDb, id: string): SeiteZeile | null {
  return db.select().from(seiten).where(eq(seiten.id, id)).get() ?? null;
}

export function ladeBereich(db: WikiDb, id: string): BereichZeile | null {
  return db.select().from(bereiche).where(eq(bereiche.id, id)).get() ?? null;
}

/** `/o/<token>/dateien/…` gehört den Dateien der Leseansicht; keine Seite soll so heißen. */
const RESERVIERTE_SEITEN_SLUGS = ["dateien"];

/** Der erste freie Slug `basis`, `basis-2`, `basis-3` … im Bereich (Papierkorb zählt mit, `ohne` nicht). */
export function freierSeitenSlug(db: WikiDb, bereichId: string, titel: string, ohne?: string): string {
  const basis = slugAus(titel) || "seite";
  const belegt = new Set(RESERVIERTE_SEITEN_SLUGS.concat(db.select({ slug: seiten.slug }).from(seiten)
    .where(ohne ? and(eq(seiten.bereichId, bereichId), ne(seiten.id, ohne)) : eq(seiten.bereichId, bereichId)).all().map((z) => z.slug)));
  return freiAus(basis, belegt);
}

export function freierBereichSlug(db: WikiDb, wunsch: string, ohne?: string): string {
  return freiAus(slugAus(wunsch) || "bereich", belegteBereichSlugs(db, ohne));
}

/** Slugs, die ein Bereich hat oder hatte (ohne den Bereich `ohne`). */
export function belegteBereichSlugs(db: WikiDb, ohne?: string): Set<string> {
  return new Set(db.select().from(bereiche).all().filter((b) => b.id !== ohne).flatMap((b) => [b.slug, ...b.alteSlugs]));
}

/** Der Bereich zu einem Slug, auch zu einem früheren (dann weicht `slug` der Zeile vom gesuchten ab). */
export function bereichNachSlug(db: WikiDb, slug: string): BereichZeile | null {
  return db.select().from(bereiche).where(eq(bereiche.slug, slug)).get()
    ?? db.select().from(bereiche).all().find((b) => b.alteSlugs.includes(slug)) ?? null;
}

function freiAus(basis: string, belegt: Set<string>): string {
  if (!belegt.has(basis)) return basis;
  for (let n = 2; ; n++) if (!belegt.has(`${basis}-${n}`)) return `${basis}-${n}`;
}

/** Alle Seiten unter `wurzelId` (ohne sie selbst), über alle Ebenen, gelöschte eingeschlossen. */
export function nachkommen(db: WikiDb, bereichId: string, wurzelId: string): SeiteZeile[] {
  const alle = db.select().from(seiten).where(eq(seiten.bereichId, bereichId)).all();
  const kinder = new Map<string, SeiteZeile[]>();
  for (const s of alle) if (s.elternId) kinder.set(s.elternId, [...(kinder.get(s.elternId) ?? []), s]);
  const raus: SeiteZeile[] = [];
  const offen = [...(kinder.get(wurzelId) ?? [])];
  const gesehen = new Set([wurzelId]);
  while (offen.length) {
    const s = offen.shift()!;
    if (gesehen.has(s.id)) continue;
    gesehen.add(s.id);
    raus.push(s);
    offen.push(...(kinder.get(s.id) ?? []));
  }
  return raus;
}

/** Seiten eines Bereichs außerhalb des Papierkorbs, nach Ebene und Sortierung. */
export function seitenDesBereichs(db: WikiDb, bereichId: string): SeiteZeile[] {
  return db.select().from(seiten).where(and(eq(seiten.bereichId, bereichId), isNull(seiten.geloeschtAm)))
    .orderBy(seiten.sortierung, seiten.titel).all();
}

/**
 * Die flache Liste als Baum. Eine Seite, deren Elternseite fehlt (im Papierkorb oder in der Liste nicht dabei),
 * steht oben — so geht im Baum nichts verloren.
 */
export function baumAus(liste: readonly SeiteKurzDTO[]): SeitenKnoten[] {
  const knoten = new Map(liste.map((s) => [s.id, { ...s, kinder: [] as SeitenKnoten[] }]));
  const wurzeln: SeitenKnoten[] = [];
  for (const k of knoten.values()) {
    const eltern = k.elternId ? knoten.get(k.elternId) : undefined;
    (eltern ? eltern.kinder : wurzeln).push(k);
  }
  const ordne = (l: SeitenKnoten[]) => { l.sort((a, b) => a.sortierung - b.sortierung || a.titel.localeCompare(b.titel, "de")); l.forEach((k) => ordne(k.kinder)); };
  ordne(wurzeln);
  return wurzeln;
}

/** Der Pfad von der obersten Ebene bis zur Seite (für die Brotkrumen), ohne Seiten im Papierkorb. */
export function pfadZu(db: WikiDb, seite: SeiteZeile): SeiteKurzDTO[] {
  const pfad: SeiteKurzDTO[] = [];
  const gesehen = new Set<string>([seite.id]);
  let eltern = seite.elternId ? ladeSeite(db, seite.elternId) : null;
  while (eltern && eltern.geloeschtAm === null && eltern.bereichId === seite.bereichId && !gesehen.has(eltern.id)) {
    gesehen.add(eltern.id);
    pfad.unshift(seiteKurz(eltern));
    eltern = eltern.elternId ? ladeSeite(db, eltern.elternId) : null;
  }
  return pfad;
}
