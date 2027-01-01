/**
 * DIE VORGÄNGE DES WIKIS MIT IHREN RECHTEPRÜFUNGEN — einmal, für alle Eingänge: Server Actions und Seiten der App,
 * die HTTP-API (`/api/v1`, Akteur aus `schluesselPruefen`), die MCP-Werkzeuge (Akteur aus `wikiAktionFuer`) und die
 * Leseansicht über den Freigabelink (Akteur aus `freigabeOeffnen`). Wer hier eine Prüfung ändert, ändert sie für
 * alle; so kann kein Eingang mehr als die App (Vorbild `wartung/_lib/vorgaenge.ts`).
 *
 * Jeder Vorgang bekommt den Akteur und prüft dessen Recht am Bereich aus der Datenbank, nie aus der Eingabe (IDOR).
 * Eine erwartbare Ablehnung wirft `WikiFehler` (`typen.ts`); was der Akteur nicht lesen darf, ist `nicht_gefunden`.
 * Schreibende Vorgänge laufen im Audit-Kontext des Akteurs (die Trigger der Tabellen schreiben die Zeilen).
 *
 * Nicht hier: `revalidatePath` (macht die App-Action danach), `auditDenied` bei einer Ablehnung (machen die Riegel
 * in `zugang.ts` bzw. die Route), Rate-Limits (die Routen, `core/ratelimit`).
 *
 * Ausgaben mit Personenbezug (`geaendertVonName`, `vonName`) sind für die App; API und MCP schicken alles durch
 * `dto.ts`. Ohne `"use server"`: Route Handler und MCP lesen die Werte hier (Falle 6).
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, max, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { withAuditContext } from "@/core/audit/server";
import { pruefeUpload } from "@/core/av/upload";
import type { DirectoryResult } from "@/core/directory";
import { pruefSatz } from "@/core/formular/fehler";
import type { WikiDb } from "../_db/client";
import { bereiche, dateien, gruppen, gruppenMitglieder, revisionen, seiten } from "../_db/schema";
import { dateiAblagePfad, dateinameAus, entferneDatei, erkenneTyp, legeDateiAb, legeFassungBereit, pruefeDatei } from "./dateien";
import { DATEI_MAX_BYTES } from "./dateiGrenzen";
import {
  bereichAenderung, bereichEingabe, feldFehlerAus, freigabeGueltigkeit, gruppeEingabe, idSchema, mitgliedEingabe, schluesselEingabe,
  seiteAendernEingabe, seiteAnlegenEingabe, seiteVerschiebenEingabe,
} from "./eingabe";
import { gruppenMitMitgliedern, nameZu } from "./gruppen";
import { aufrufStatistik, aufrufZaehlen, bereichAusFreigabe, freigabeAbgelaufen, freigabeAktiv, freigabeAus, freigabeSetzen } from "./freigabe";
import { dateiPfad, seitePfad } from "./pfade";
import { auditAkteur, darfLesen, darfSchreiben, istAdmin } from "./rechte";
import { legeSchluesselAn, listeSchluessel, widerrufeSchluessel } from "./schluessel";
import {
  baumAus, belegteBereichSlugs, bereichNachSlug, freierBereichSlug, freierSeitenSlug, ladeBereich, ladeSeite, nachkommen, pfadZu, seiteKurz, seiteVoll, seitenDesBereichs,
  type BereichZeile, type SeiteZeile,
} from "./seiten";
import { sucheInBereichen } from "./suche";
import { verweisAufloeser, type Verweisziel } from "./verweise";
import {
  RevisionsKonflikt, WikiFehler, type Akteur, type BereichDTO, type BereichVerwaltungDTO, type DateiDTO, type FreigabeGueltigkeit,
  type GruppeDTO, type RevisionDTO, type RevisionMitInhaltDTO, type SchluesselDTO, type SeiteDTO, type SeiteKurzDTO, type SeitenKnoten, type SuchTrefferDTO,
} from "./typen";

const NICHT_GEFUNDEN = "Das gibt es hier nicht (mehr).";
const SEITE_FEHLT = "Diese Seite gibt es nicht (mehr).";
const BEREICH_FEHLT = "Diesen Bereich gibt es nicht (mehr).";
const NUR_LESEN = "In diesem Bereich darfst du nur lesen.";
const NUR_ADMIN = "Das dürfen nur die Admins des Wikis.";
const GRUPPE_FEHLT = "Diese Gruppe gibt es nicht (mehr).";

// ---------------------------------------------------------------- Hilfen

function geprueft<T>(schema: z.ZodType<T, unknown>, eingabe: unknown): T {
  const r = schema.safeParse(eingabe);
  if (r.success) return r.data;
  const felder = feldFehlerAus(r.error);
  throw new WikiFehler("ungueltig", pruefSatz(felder), felder);
}

function pruefeId(id: unknown, meldung = NICHT_GEFUNDEN): asserts id is string {
  if (!idSchema.safeParse(id).success) throw new WikiFehler("nicht_gefunden", meldung);
}

/** Schreibt im Audit-Kontext des Akteurs, in einer Transaktion. */
function schreibend<T>(db: WikiDb, akteur: Akteur, arbeit: (tx: WikiDb) => T): T {
  return withAuditContext({ actor: auditAkteur(akteur) }, () => db.transaction((tx) => arbeit(tx as unknown as WikiDb)));
}

function wer(akteur: Akteur): { sub: string | null; name: string | null } {
  if (akteur.art === "person") return { sub: akteur.sub || null, name: akteur.name };
  if (akteur.art === "schluessel") return { sub: null, name: `API: ${akteur.name}` };
  return { sub: null, name: null };
}

function mussAdmin(akteur: Akteur): void {
  if (!istAdmin(akteur)) throw new WikiFehler(akteur.art === "person" && akteur.zugang ? "verboten" : "nicht_gefunden", NUR_ADMIN);
}

function lesbarerBereich(db: WikiDb, akteur: Akteur, bereichId: unknown): BereichZeile {
  pruefeId(bereichId, BEREICH_FEHLT);
  const b = ladeBereich(db, bereichId);
  if (!b || !darfLesen(akteur, b)) throw new WikiFehler("nicht_gefunden", BEREICH_FEHLT);
  return b;
}

function schreibbarerBereich(db: WikiDb, akteur: Akteur, bereichId: unknown): BereichZeile {
  const b = lesbarerBereich(db, akteur, bereichId);
  if (!darfSchreiben(akteur, b)) throw new WikiFehler("verboten", NUR_LESEN);
  return b;
}

/** Eine Seite, die der Akteur lesen darf. Im Papierkorb nur für Schreibende und nur mit `auchGeloescht`. */
function lesbareSeite(db: WikiDb, akteur: Akteur, seiteId: unknown, auchGeloescht = false): { seite: SeiteZeile; bereich: BereichZeile } {
  pruefeId(seiteId, SEITE_FEHLT);
  const seite = ladeSeite(db, seiteId);
  const bereich = seite ? ladeBereich(db, seite.bereichId) : null;
  if (!seite || !bereich || !darfLesen(akteur, bereich)) throw new WikiFehler("nicht_gefunden", SEITE_FEHLT);
  if (seite.geloeschtAm !== null && !(auchGeloescht && darfSchreiben(akteur, bereich))) throw new WikiFehler("nicht_gefunden", SEITE_FEHLT);
  return { seite, bereich };
}

function schreibbareSeite(db: WikiDb, akteur: Akteur, seiteId: unknown, auchGeloescht = false): { seite: SeiteZeile; bereich: BereichZeile } {
  const r = lesbareSeite(db, akteur, seiteId, auchGeloescht);
  if (!darfSchreiben(akteur, r.bereich)) throw new WikiFehler("verboten", NUR_LESEN);
  return r;
}

function bereichDto(akteur: Akteur, b: BereichZeile, jetzt: number): BereichDTO {
  return { id: b.id, name: b.name, slug: b.slug, sortierung: b.sortierung, darfSchreiben: darfSchreiben(akteur, b), freigabeAktiv: freigabeAktiv(b, jetzt) };
}

function alleBereiche(db: WikiDb): BereichZeile[] {
  return db.select().from(bereiche).orderBy(asc(bereiche.sortierung), asc(bereiche.name)).all();
}

// ---------------------------------------------------------------- Lesen (Person, Schlüssel, Freigabe)

/** Die Bereiche, die der Akteur lesen darf, in ihrer Reihenfolge. */
export function bereicheLesen(db: WikiDb, akteur: Akteur, jetzt = Date.now()): BereichDTO[] {
  return alleBereiche(db).filter((b) => darfLesen(akteur, b)).map((b) => bereichDto(akteur, b, jetzt));
}

/** Ein lesbarer Bereich nach Kennung oder Slug. Ein früherer Slug findet ihn auch; `slug` im Ergebnis ist der heutige. */
export function bereichLesen(db: WikiDb, akteur: Akteur, idOderSlug: string, jetzt = Date.now()): BereichDTO {
  const b = idSchema.safeParse(idOderSlug).success ? ladeBereich(db, idOderSlug) : bereichNachSlug(db, idOderSlug);
  if (!b || !darfLesen(akteur, b)) throw new WikiFehler("nicht_gefunden", BEREICH_FEHLT);
  return bereichDto(akteur, b, jetzt);
}

/** Alle Seiten eines lesbaren Bereichs (ohne Papierkorb), flach; `baumAus` macht den Baum. */
export function seitenLesen(db: WikiDb, akteur: Akteur, bereichId: string): SeiteKurzDTO[] {
  const b = lesbarerBereich(db, akteur, bereichId);
  return seitenDesBereichs(db, b.id).map(seiteKurz);
}

export function seitenbaum(db: WikiDb, akteur: Akteur, bereichId: string): SeitenKnoten[] {
  return baumAus(seitenLesen(db, akteur, bereichId));
}

export interface SeiteMitPfad { seite: SeiteDTO; bereich: BereichDTO; pfad: SeiteKurzDTO[] }

/** Eine Seite samt Bereich und Pfad (Brotkrumen). Seiten im Papierkorb nur mit `auchGeloescht` und Schreibrecht. */
export function seiteLesen(db: WikiDb, akteur: Akteur, seiteId: string, optionen: { auchGeloescht?: boolean; jetzt?: number } = {}): SeiteMitPfad {
  const { seite, bereich } = lesbareSeite(db, akteur, seiteId, optionen.auchGeloescht);
  return { seite: seiteVoll(seite), bereich: bereichDto(akteur, bereich, optionen.jetzt ?? Date.now()), pfad: pfadZu(db, seite) };
}

/** Wie `seiteLesen`, über die Slugs aus der Adresse (`/b/<bereich>/<seite>`). */
export function seiteNachSlug(db: WikiDb, akteur: Akteur, bereichSlug: string, seitenSlug: string, jetzt = Date.now()): SeiteMitPfad {
  const b = bereichNachSlug(db, bereichSlug);
  if (!b || !darfLesen(akteur, b)) throw new WikiFehler("nicht_gefunden", SEITE_FEHLT);
  const s = db.select().from(seiten).where(and(eq(seiten.bereichId, b.id), eq(seiten.slug, seitenSlug), isNull(seiten.geloeschtAm))).get();
  if (!s) throw new WikiFehler("nicht_gefunden", SEITE_FEHLT);
  return { seite: seiteVoll(s), bereich: bereichDto(akteur, b, jetzt), pfad: pfadZu(db, s) };
}

/**
 * Alle Seiten, auf die eine Seite im Bereich `bereichId` mit `[[Titel]]` zeigen kann: nur, was der Akteur lesen darf
 * (die Freigabe also nur ihren Bereich, mit den Adressen aus `pfad`).
 */
export function verweisziele(db: WikiDb, akteur: Akteur, bereichId: string, pfad: (bereichSlug: string, seitenSlug: string) => string = seitePfad): Verweisziel[] {
  return alleBereiche(db).filter((b) => darfLesen(akteur, b)).flatMap((b) =>
    seitenDesBereichs(db, b.id).map((s) => ({ titel: s.titel, slug: s.slug, pfad: pfad(b.slug, s.slug), hier: b.id === bereichId, bereich: b.name })));
}

/** Die Auflösung für `seitenLink` der Darstellung; ohne `[[` im Text spart sie sich die Abfrage. */
export function verweisLink(db: WikiDb, akteur: Akteur, seite: { inhalt: string; bereichId: string }): (ziel: string) => string | null {
  return seite.inhalt.includes("[[") ? verweisAufloeser(verweisziele(db, akteur, seite.bereichId)) : () => null;
}

/** Die Fassungen einer Seite, neueste zuerst. */
export function revisionenLesen(db: WikiDb, akteur: Akteur, seiteId: string): RevisionDTO[] {
  const { seite } = lesbareSeite(db, akteur, seiteId, true);
  return db.select({ nr: revisionen.nr, titel: revisionen.titel, notiz: revisionen.notiz, am: revisionen.am, vonName: revisionen.vonName })
    .from(revisionen).where(eq(revisionen.seiteId, seite.id)).orderBy(sql`${revisionen.nr} DESC`).all();
}

export function revisionLesen(db: WikiDb, akteur: Akteur, seiteId: string, nr: number): RevisionMitInhaltDTO {
  const { seite } = lesbareSeite(db, akteur, seiteId, true);
  const r = Number.isInteger(nr)
    ? db.select().from(revisionen).where(and(eq(revisionen.seiteId, seite.id), eq(revisionen.nr, nr))).get()
    : undefined;
  if (!r) throw new WikiFehler("nicht_gefunden", "Diese Fassung gibt es nicht.");
  return { nr: r.nr, titel: r.titel, notiz: r.notiz, am: r.am, vonName: r.vonName, inhalt: r.inhalt };
}

/**
 * Volltextsuche über alle Bereiche, die der Akteur lesen darf (mit `bereichId` nur dort). Ein Bereich, den er
 * nicht lesen darf, liefert keine Treffer — auch nicht, wenn er ihn ausdrücklich nennt.
 */
export function suchen(db: WikiDb, akteur: Akteur, begriff: string, optionen: { bereichId?: string; grenze?: number } = {}): SuchTrefferDTO[] {
  const lesbar = new Map(alleBereiche(db).filter((b) => darfLesen(akteur, b)).map((b) => [b.id, b]));
  const ids = optionen.bereichId ? (lesbar.has(optionen.bereichId) ? [optionen.bereichId] : []) : [...lesbar.keys()];
  const treffer = sucheInBereichen(db, ids, begriff.slice(0, 200), Math.min(Math.max(optionen.grenze ?? 20, 1), 100));
  if (treffer.length === 0) return [];
  const zeilen = new Map(db.select().from(seiten).where(inArray(seiten.id, treffer.map((t) => t.seiteId))).all().map((s) => [s.id, s]));
  return treffer.flatMap((t) => {
    const s = zeilen.get(t.seiteId);
    const b = s ? lesbar.get(s.bereichId) : undefined;
    if (!s || !b || s.geloeschtAm !== null) return [];
    return [{ seiteId: s.id, bereichId: b.id, bereichName: b.name, bereichSlug: b.slug, titel: s.titel, slug: s.slug, auszug: t.auszug }];
  });
}

/** Der Papierkorb eines Bereichs (nur Schreibende): je Löschvorgang die oberste Seite, neueste zuerst. */
export function papierkorb(db: WikiDb, akteur: Akteur, bereichId: string): (SeiteKurzDTO & { geloeschtAm: number })[] {
  const b = schreibbarerBereich(db, akteur, bereichId);
  const geloescht = db.select().from(seiten).where(and(eq(seiten.bereichId, b.id), isNotNull(seiten.geloeschtAm))).all();
  const nachId = new Map(geloescht.map((s) => [s.id, s]));
  return geloescht
    .filter((s) => !(s.elternId && nachId.get(s.elternId)?.geloeschtAm === s.geloeschtAm))
    .sort((x, y) => y.geloeschtAm! - x.geloeschtAm!)
    .map((s) => ({ ...seiteKurz(s), geloeschtAm: s.geloeschtAm! }));
}

// ---------------------------------------------------------------- Seiten schreiben (Person, Schlüssel mit Recht schreiben)

function naechsteSortierung(db: WikiDb, bereichId: string, elternId: string | null): number {
  const r = db.select({ m: max(seiten.sortierung) }).from(seiten)
    .where(and(eq(seiten.bereichId, bereichId), elternId ? eq(seiten.elternId, elternId) : isNull(seiten.elternId), isNull(seiten.geloeschtAm))).get();
  return (r?.m ?? -1) + 1;
}

function pruefeEltern(db: WikiDb, bereichId: string, elternId: string | null, seiteId?: string): void {
  if (elternId === null) return;
  const e = ladeSeite(db, elternId);
  if (!e || e.bereichId !== bereichId || e.geloeschtAm !== null) {
    throw new WikiFehler("ungueltig", "Die Elternseite gibt es in diesem Bereich nicht.", { elternId: "Die Elternseite gibt es in diesem Bereich nicht." });
  }
  if (seiteId && (e.id === seiteId || nachkommen(db, bereichId, seiteId).some((n) => n.id === e.id))) {
    throw new WikiFehler("ungueltig", "Eine Seite kann nicht unter sich selbst stehen.", { elternId: "Eine Seite kann nicht unter sich selbst stehen." });
  }
}

/** Legt eine Seite an (Fassung 1). */
export function seiteAnlegen(db: WikiDb, akteur: Akteur, eingabe: unknown): SeiteDTO {
  const e = geprueft(seiteAnlegenEingabe, eingabe);
  const b = schreibbarerBereich(db, akteur, e.bereichId);
  return schreibend(db, akteur, (tx) => {
    pruefeEltern(tx, b.id, e.elternId);
    const jetzt = Date.now();
    const von = wer(akteur);
    const id = randomUUID();
    const zeile = tx.insert(seiten).values({
      id, bereichId: b.id, elternId: e.elternId, titel: e.titel, slug: freierSeitenSlug(tx, b.id, e.titel), inhalt: e.inhalt,
      sortierung: naechsteSortierung(tx, b.id, e.elternId), revision: 1, angelegtAm: jetzt, geaendertAm: jetzt,
      geaendertVonSub: von.sub, geaendertVonName: von.name,
    }).returning().get();
    tx.insert(revisionen).values({ id: randomUUID(), seiteId: id, nr: 1, titel: e.titel, inhalt: e.inhalt, notiz: e.notiz, am: jetzt, vonSub: von.sub, vonName: von.name }).run();
    return seiteVoll(zeile);
  });
}

/** Schreibt eine neue Fassung, wenn sich Titel oder Inhalt geändert haben; sonst bleibt alles, wie es ist. */
function neueFassung(tx: WikiDb, akteur: Akteur, seite: SeiteZeile, erwartet: number, titel: string, inhalt: string, notiz: string): SeiteDTO {
  if (seite.revision !== erwartet) throw new RevisionsKonflikt(seite.revision);
  if (titel === seite.titel && inhalt === seite.inhalt) return seiteVoll(seite);
  const jetzt = Date.now();
  const von = wer(akteur);
  const neu = tx.update(seiten).set({ titel, inhalt, revision: erwartet + 1, geaendertAm: jetzt, geaendertVonSub: von.sub, geaendertVonName: von.name })
    .where(and(eq(seiten.id, seite.id), eq(seiten.revision, erwartet))).returning().get();
  if (!neu) throw new RevisionsKonflikt(ladeSeite(tx, seite.id)?.revision ?? erwartet);
  tx.insert(revisionen).values({ id: randomUUID(), seiteId: seite.id, nr: erwartet + 1, titel, inhalt, notiz, am: jetzt, vonSub: von.sub, vonName: von.name }).run();
  return seiteVoll(neu);
}

/**
 * Ändert Titel und/oder Inhalt — nur auf der Fassung, die der Akteur gelesen hat (`revision`). Ist die Seite
 * inzwischen weiter, wirft es `RevisionsKonflikt` mit der aktuellen Fassung (API: 409, MCP: Fehlermeldung).
 * Der Slug bleibt beim Umbenennen stehen.
 */
export function seiteAendern(db: WikiDb, akteur: Akteur, seiteId: string, eingabe: unknown): SeiteDTO {
  const e = geprueft(seiteAendernEingabe, eingabe);
  const { seite } = schreibbareSeite(db, akteur, seiteId);
  return schreibend(db, akteur, (tx) => neueFassung(tx, akteur, ladeSeite(tx, seite.id) ?? seite, e.revision, e.titel ?? seite.titel, e.inhalt ?? seite.inhalt, e.notiz));
}

/**
 * Holt eine alte Fassung zurück, als neue Fassung (der Verlauf bleibt vollständig). Mit `erwarteteRevision` nur,
 * wenn die Seite noch auf diesem Stand ist.
 */
export function revisionWiederherstellen(db: WikiDb, akteur: Akteur, seiteId: string, nr: number, erwarteteRevision?: number): SeiteDTO {
  const { seite } = schreibbareSeite(db, akteur, seiteId);
  const alt = revisionLesen(db, akteur, seite.id, nr);
  return schreibend(db, akteur, (tx) => {
    const aktuell = ladeSeite(tx, seite.id) ?? seite;
    return neueFassung(tx, akteur, aktuell, erwarteteRevision ?? aktuell.revision, alt.titel, alt.inhalt, `Fassung ${nr} wiederhergestellt`);
  });
}

/**
 * Hängt eine Seite (mit allem darunter) um: unter eine andere Seite, auf die oberste Ebene, an eine andere Stelle
 * unter den Geschwistern oder in einen anderen Bereich (Schreibrecht in beiden). Keine neue Fassung.
 */
export function seiteVerschieben(db: WikiDb, akteur: Akteur, seiteId: string, eingabe: unknown): SeiteDTO {
  const e = geprueft(seiteVerschiebenEingabe, eingabe);
  const { seite } = schreibbareSeite(db, akteur, seiteId);
  const ziel = e.bereichId && e.bereichId !== seite.bereichId ? schreibbarerBereich(db, akteur, e.bereichId).id : seite.bereichId;
  return schreibend(db, akteur, (tx) => {
    pruefeEltern(tx, ziel, e.elternId, ziel === seite.bereichId ? seite.id : undefined);
    if (ziel !== seite.bereichId) {
      for (const s of [seite, ...nachkommen(tx, seite.bereichId, seite.id)]) {
        tx.update(seiten).set({ bereichId: ziel, slug: freierSeitenSlug(tx, ziel, s.slug, s.id) }).where(eq(seiten.id, s.id)).run();
      }
    }
    const geschwister = tx.select({ id: seiten.id }).from(seiten)
      .where(and(eq(seiten.bereichId, ziel), e.elternId ? eq(seiten.elternId, e.elternId) : isNull(seiten.elternId), isNull(seiten.geloeschtAm), ne(seiten.id, seite.id)))
      .orderBy(asc(seiten.sortierung), asc(seiten.titel)).all().map((g) => g.id);
    geschwister.splice(Math.min(e.position ?? geschwister.length, geschwister.length), 0, seite.id);
    geschwister.forEach((id, i) => {
      tx.update(seiten).set(id === seite.id ? { sortierung: i, elternId: e.elternId } : { sortierung: i }).where(eq(seiten.id, id)).run();
    });
    return seiteVoll(ladeSeite(tx, seite.id)!);
  });
}

/** Legt eine Seite mit allem darunter in den Papierkorb (alle mit demselben Zeitpunkt). Gibt die Anzahl zurück. */
export function seiteLoeschen(db: WikiDb, akteur: Akteur, seiteId: string): number {
  const { seite } = schreibbareSeite(db, akteur, seiteId);
  return schreibend(db, akteur, (tx) => {
    const jetzt = Date.now();
    const ids = [seite, ...nachkommen(tx, seite.bereichId, seite.id)].filter((s) => s.geloeschtAm === null).map((s) => s.id);
    tx.update(seiten).set({ geloeschtAm: jetzt }).where(inArray(seiten.id, ids)).run();
    return ids.length;
  });
}

/**
 * Holt eine Seite aus dem Papierkorb, mit den Seiten, die im selben Vorgang gelöscht wurden. Liegt ihre
 * Elternseite noch im Papierkorb, kommt sie auf die oberste Ebene.
 */
export function seiteWiederherstellen(db: WikiDb, akteur: Akteur, seiteId: string): SeiteDTO {
  const { seite } = schreibbareSeite(db, akteur, seiteId, true);
  if (seite.geloeschtAm === null) return seiteVoll(seite);
  return schreibend(db, akteur, (tx) => {
    const ids = [seite, ...nachkommen(tx, seite.bereichId, seite.id)].filter((s) => s.geloeschtAm === seite.geloeschtAm).map((s) => s.id);
    tx.update(seiten).set({ geloeschtAm: null }).where(inArray(seiten.id, ids)).run();
    const eltern = seite.elternId ? ladeSeite(tx, seite.elternId) : null;
    const elternId = eltern && eltern.geloeschtAm === null && eltern.bereichId === seite.bereichId ? eltern.id : null;
    tx.update(seiten).set({ elternId, sortierung: naechsteSortierung(tx, seite.bereichId, elternId) }).where(eq(seiten.id, seite.id)).run();
    return seiteVoll(ladeSeite(tx, seite.id)!);
  });
}

/**
 * Löscht eine Seite im Papierkorb endgültig, mit den Seiten aus demselben Löschvorgang, allen Fassungen und Dateien.
 * Nur Modul-Admins: das holt niemand zurück. Gibt die Anzahl der Seiten zurück.
 */
export async function seiteEndgueltigLoeschen(db: WikiDb, akteur: Akteur, seiteId: string): Promise<number> {
  mussAdmin(akteur);
  const { seite } = lesbareSeite(db, akteur, seiteId, true);
  if (seite.geloeschtAm === null) throw new WikiFehler("ungueltig", "Diese Seite liegt nicht im Papierkorb.");
  const { ids, ablagen } = schreibend(db, akteur, (tx) => {
    const ids = [seite, ...nachkommen(tx, seite.bereichId, seite.id)].filter((s) => s.geloeschtAm === seite.geloeschtAm).map((s) => s.id);
    const ablagen = tx.select({ id: dateien.id }).from(dateien).where(inArray(dateien.seiteId, ids)).all().map((d) => d.id);
    tx.delete(dateien).where(inArray(dateien.seiteId, ids)).run(); // ausdrücklich, damit jede Datei im Audit steht
    tx.delete(revisionen).where(inArray(revisionen.seiteId, ids)).run();
    tx.delete(seiten).where(inArray(seiten.id, ids)).run();
    return { ids, ablagen };
  });
  for (const id of ablagen) await entferneDatei(id);
  return ids.length;
}

// ---------------------------------------------------------------- Dateien

function dateiDto(d: typeof dateien.$inferSelect): DateiDTO {
  return { id: d.id, seiteId: d.seiteId, name: d.name, mime: d.mime, art: d.art, groesse: d.groesse, angelegtAm: d.angelegtAm, pfad: dateiPfad(d.id) };
}

/** Was abgelegt werden darf — die eine Prüfung für Hochladen und Ersetzen. */
async function gepruefterUpload(bytes: Uint8Array) {
  // Erst der Virenscan, dann `sharp`; was schon an Größe oder Typ scheitert, muss der Scanner nicht sehen.
  if (bytes.byteLength <= DATEI_MAX_BYTES && erkenneTyp(bytes)) {
    const ablehnung = await pruefeUpload(bytes, "wiki");
    if (ablehnung) throw new WikiFehler(ablehnung.grund === "fund" ? "schadsoftware" : "pruefung_nicht_moeglich", ablehnung.fehler);
  }
  const geprueft = await pruefeDatei(bytes);
  if (geprueft === "zu_gross") throw new WikiFehler("zu_gross", "Die Datei ist zu groß.");
  if (geprueft === "dateityp") throw new WikiFehler("dateityp", "Nur Bilder (PNG, JPEG, WebP, GIF) und PDF.");
  return geprueft;
}

/**
 * Hängt eine Datei an eine Seite (Bild oder PDF, `dateien.ts`). Der Inhalt bleibt unverändert; ein Bild bindet
 * man danach mit `![Beschreibung](<pfad>)` ein.
 */
export async function dateiSpeichern(db: WikiDb, akteur: Akteur, seiteId: string, datei: { name: string; bytes: Uint8Array }): Promise<DateiDTO> {
  const { seite } = schreibbareSeite(db, akteur, seiteId);
  const geprueft = await gepruefterUpload(datei.bytes);
  const id = randomUUID();
  await legeDateiAb(id, geprueft.inhalt);
  try {
    return schreibend(db, akteur, (tx) => {
      lesbareSeite(tx, akteur, seite.id); // liegt sie inzwischen im Papierkorb?
      const von = wer(akteur);
      const zeile = tx.insert(dateien).values({
        id, seiteId: seite.id, name: dateinameAus(datei.name, geprueft.mime), mime: geprueft.mime, art: geprueft.art,
        groesse: geprueft.inhalt.byteLength, angelegtAm: Date.now(), angelegtVonSub: von.sub, angelegtVonName: von.name,
      }).returning().get();
      return dateiDto(zeile);
    });
  } catch (e) {
    await entferneDatei(id);
    throw e;
  }
}

/**
 * Ersetzt den Inhalt einer Datei durch eine neue Fassung. Die Kennung bleibt, und mit ihr jede Adresse
 * (`/dateien/<id>`, `/o/<token>/dateien/<id>`), etwa hinter einem gedruckten QR-Code. Ein PDF bleibt ein PDF, ein
 * Bild ein Bild, sonst passte der Schnipsel im Markdown nicht mehr. `angelegt*` meint danach die neue Fassung;
 * die alte wird nicht aufgehoben.
 */
export async function dateiErsetzen(db: WikiDb, akteur: Akteur, dateiId: string, datei: { name: string; bytes: Uint8Array }): Promise<DateiDTO> {
  pruefeId(dateiId);
  const alt = db.select().from(dateien).where(eq(dateien.id, dateiId)).get();
  if (!alt) throw new WikiFehler("nicht_gefunden", NICHT_GEFUNDEN);
  schreibbareSeite(db, akteur, alt.seiteId);
  const geprueft = await gepruefterUpload(datei.bytes);
  if (geprueft.art !== alt.art) {
    throw new WikiFehler("dateityp", alt.art === "anhang" ? "Ein PDF lässt sich nur durch ein PDF ersetzen." : "Ein Bild lässt sich nur durch ein Bild ersetzen.");
  }
  const fassung = await legeFassungBereit(alt.id, geprueft.inhalt);
  try {
    return schreibend(db, akteur, (tx) => {
      schreibbareSeite(tx, akteur, alt.seiteId); // Papierkorb oder Rechte inzwischen geändert?
      const von = wer(akteur);
      const zeile = tx.update(dateien).set({
        name: dateinameAus(datei.name, geprueft.mime), mime: geprueft.mime, groesse: geprueft.inhalt.byteLength,
        angelegtAm: Date.now(), angelegtVonSub: von.sub, angelegtVonName: von.name,
      }).where(eq(dateien.id, alt.id)).returning().get();
      if (!zeile) throw new WikiFehler("nicht_gefunden", NICHT_GEFUNDEN); // inzwischen gelöscht
      fassung.einsetzen(); // zuletzt: scheitert es, rollt die Zeile zurück
      return dateiDto(zeile);
    });
  } catch (e) {
    await fassung.verwerfen();
    throw e;
  }
}

/** Die Dateien einer lesbaren Seite, älteste zuerst. */
export function dateienDerSeite(db: WikiDb, akteur: Akteur, seiteId: string): DateiDTO[] {
  const { seite } = lesbareSeite(db, akteur, seiteId, true);
  return db.select().from(dateien).where(eq(dateien.seiteId, seite.id)).orderBy(asc(dateien.angelegtAm)).all().map(dateiDto);
}

/**
 * Eine Datei zum Ausliefern: Metadaten und Pfad in der Ablage, wenn der Akteur die Seite lesen darf (auch über
 * den Freigabelink). Die Route setzt `Content-Type` aus `mime`, `X-Content-Type-Options: nosniff` und bei einem
 * Anhang `Content-Disposition: attachment`.
 */
export function dateiLesen(db: WikiDb, akteur: Akteur, dateiId: string): { datei: DateiDTO; ablage: string } {
  pruefeId(dateiId);
  const d = db.select().from(dateien).where(eq(dateien.id, dateiId)).get();
  if (!d) throw new WikiFehler("nicht_gefunden", NICHT_GEFUNDEN);
  lesbareSeite(db, akteur, d.seiteId);
  return { datei: dateiDto(d), ablage: dateiAblagePfad(d.id) };
}

export async function dateiLoeschen(db: WikiDb, akteur: Akteur, dateiId: string): Promise<void> {
  pruefeId(dateiId);
  const d = db.select().from(dateien).where(eq(dateien.id, dateiId)).get();
  if (!d) throw new WikiFehler("nicht_gefunden", NICHT_GEFUNDEN);
  schreibbareSeite(db, akteur, d.seiteId, true);
  schreibend(db, akteur, (tx) => tx.delete(dateien).where(eq(dateien.id, d.id)).run());
  await entferneDatei(d.id);
}

// ---------------------------------------------------------------- Bereiche verwalten (Modul-Admin)

function verwaltungDto(db: WikiDb, akteur: Akteur, b: BereichZeile, jetzt: number): BereichVerwaltungDTO {
  return {
    ...bereichDto(akteur, b, jetzt), lesenAlle: b.lesenAlle, lesen: b.lesen, schreiben: b.schreiben,
    freigabe: {
      an: b.freigabeAn, token: b.freigabeToken, gueltigTage: b.freigabeGueltigTage as FreigabeGueltigkeit, ablaufAm: b.freigabeAblaufAm,
      abgelaufen: freigabeAbgelaufen(b, jetzt), ...aufrufStatistik(db, b.id, jetzt),
    },
  };
}

export function bereicheVerwalten(db: WikiDb, akteur: Akteur, jetzt = Date.now()): BereichVerwaltungDTO[] {
  mussAdmin(akteur);
  return alleBereiche(db).map((b) => verwaltungDto(db, akteur, b, jetzt));
}

export function bereichVerwalten(db: WikiDb, akteur: Akteur, bereichId: string, jetzt = Date.now()): BereichVerwaltungDTO {
  mussAdmin(akteur);
  return verwaltungDto(db, akteur, lesbarerBereich(db, akteur, bereichId), jetzt);
}

export function bereichAnlegen(db: WikiDb, akteur: Akteur, eingabe: unknown): BereichVerwaltungDTO {
  mussAdmin(akteur);
  const e = geprueft(bereichEingabe, eingabe);
  return schreibend(db, akteur, (tx) => {
    pruefeGruppen(tx, e.lesen, "lesen");
    pruefeGruppen(tx, e.schreiben, "schreiben");
    const jetzt = Date.now();
    const m = tx.select({ m: max(bereiche.sortierung) }).from(bereiche).get();
    const zeile = tx.insert(bereiche).values({
      id: randomUUID(), name: e.name, slug: freierBereichSlug(tx, e.slug ?? e.name), sortierung: (m?.m ?? -1) + 1,
      lesenAlle: e.lesenAlle, lesen: e.lesen, schreiben: e.schreiben, angelegtAm: jetzt, geaendertAm: jetzt,
    }).returning().get();
    return verwaltungDto(tx, akteur, zeile, jetzt);
  });
}

/** Nur Gruppen, die es gibt — eine verwaiste Kennung griffe nie und stünde unlesbar in der Verwaltung. */
function pruefeGruppen(tx: WikiDb, ids: readonly string[], feld: "lesen" | "schreiben"): void {
  if (ids.length === 0) return;
  const da = new Set(tx.select({ id: gruppen.id }).from(gruppen).where(inArray(gruppen.id, [...ids])).all().map((g) => g.id));
  if (ids.some((id) => !da.has(id))) throw new WikiFehler("ungueltig", GRUPPE_FEHLT, { [feld]: GRUPPE_FEHLT });
}

/**
 * Umbenennen, Slug und Zugriff (`lesenAlle`/`lesen`/`schreiben`) ändern. Ein belegter Slug wird abgelehnt, nicht
 * umgebogen; der bisherige bleibt als Umleitung (`alteSlugs`).
 */
export function bereichAendern(db: WikiDb, akteur: Akteur, bereichId: string, eingabe: unknown): BereichVerwaltungDTO {
  mussAdmin(akteur);
  const e = geprueft(bereichAenderung, eingabe);
  const b = lesbarerBereich(db, akteur, bereichId);
  return schreibend(db, akteur, (tx) => {
    const neuerSlug = e.slug !== undefined && e.slug !== b.slug ? e.slug : null;
    if (neuerSlug && belegteBereichSlugs(tx, b.id).has(neuerSlug)) {
      throw new WikiFehler("ungueltig", "Diese Adresse hat oder hatte schon ein anderer Bereich.", { slug: "Diese Adresse hat oder hatte schon ein anderer Bereich." });
    }
    if (e.lesen !== undefined) pruefeGruppen(tx, e.lesen, "lesen");
    if (e.schreiben !== undefined) pruefeGruppen(tx, e.schreiben, "schreiben");
    const jetzt = Date.now();
    const zeile = tx.update(bereiche).set({
      ...(e.name !== undefined ? { name: e.name } : {}), ...(neuerSlug ? { slug: neuerSlug, alteSlugs: [...b.alteSlugs.filter((s) => s !== neuerSlug), b.slug] } : {}),
      ...(e.lesenAlle !== undefined ? { lesenAlle: e.lesenAlle } : {}),
      ...(e.lesen !== undefined ? { lesen: e.lesen } : {}), ...(e.schreiben !== undefined ? { schreiben: e.schreiben } : {}), geaendertAm: jetzt,
    }).where(eq(bereiche.id, b.id)).returning().get();
    return verwaltungDto(tx, akteur, zeile, jetzt);
  });
}

/** Setzt die Reihenfolge der Bereiche; nicht genannte kommen dahinter. */
export function bereicheSortieren(db: WikiDb, akteur: Akteur, ids: readonly string[]): void {
  mussAdmin(akteur);
  schreibend(db, akteur, (tx) => {
    const alle = alleBereiche(tx).map((b) => b.id);
    const reihe = [...ids.filter((id) => alle.includes(id)), ...alle.filter((id) => !ids.includes(id))];
    reihe.forEach((id, i) => tx.update(bereiche).set({ sortierung: i }).where(eq(bereiche.id, id)).run());
  });
}

/** Löscht einen Bereich — nur, wenn keine Seite (auch nicht im Papierkorb) darin liegt. */
export function bereichLoeschen(db: WikiDb, akteur: Akteur, bereichId: string): void {
  mussAdmin(akteur);
  const b = lesbarerBereich(db, akteur, bereichId);
  schreibend(db, akteur, (tx) => {
    if (tx.select({ id: seiten.id }).from(seiten).where(eq(seiten.bereichId, b.id)).limit(1).get()) {
      throw new WikiFehler("ungueltig", "In diesem Bereich liegen noch Seiten.");
    }
    tx.delete(bereiche).where(eq(bereiche.id, b.id)).run();
  });
}

// ---------------------------------------------------------------- Freigabelink (Modul-Admin; Öffnen ohne Anmeldung)

/** Schaltet den Freigabelink ein bzw. setzt seine Gültigkeit neu (ab jetzt). Der Link bleibt derselbe. */
export function freigabeEinschalten(db: WikiDb, akteur: Akteur, bereichId: string, gueltigTage: unknown, jetzt = Date.now()): BereichVerwaltungDTO {
  mussAdmin(akteur);
  const tage = geprueft(freigabeGueltigkeit, gueltigTage);
  const b = lesbarerBereich(db, akteur, bereichId);
  return schreibend(db, akteur, (tx) => { freigabeSetzen(tx, b.id, tage, false, jetzt); return verwaltungDto(tx, akteur, ladeBereich(tx, b.id)!, jetzt); });
}

/** Erzeugt einen neuen Link; der bisherige funktioniert danach nicht mehr. Schaltet die Freigabe ein. */
export function freigabeNeuErzeugen(db: WikiDb, akteur: Akteur, bereichId: string, gueltigTage?: unknown, jetzt = Date.now()): BereichVerwaltungDTO {
  mussAdmin(akteur);
  const b = lesbarerBereich(db, akteur, bereichId);
  const tage = gueltigTage === undefined ? (b.freigabeGueltigTage as FreigabeGueltigkeit) : geprueft(freigabeGueltigkeit, gueltigTage);
  return schreibend(db, akteur, (tx) => { freigabeSetzen(tx, b.id, tage, true, jetzt); return verwaltungDto(tx, akteur, ladeBereich(tx, b.id)!, jetzt); });
}

export function freigabeAusschalten(db: WikiDb, akteur: Akteur, bereichId: string, jetzt = Date.now()): BereichVerwaltungDTO {
  mussAdmin(akteur);
  const b = lesbarerBereich(db, akteur, bereichId);
  return schreibend(db, akteur, (tx) => { freigabeAus(tx, b.id, jetzt); return verwaltungDto(tx, akteur, ladeBereich(tx, b.id)!, jetzt); });
}

/**
 * Öffnet einen Freigabelink: der Akteur für die Leseansicht und sein Bereich, oder `null` (falsch, abgeschaltet,
 * abgelaufen — immer dasselbe). Danach liest die Leseansicht mit diesem Akteur über `seitenbaum`, `seiteNachSlug`,
 * `suchen` und `dateiLesen`; zählen mit `freigabeAufrufZaehlen`. Rate-Limit und `noindex` setzt die Route.
 */
export function freigabeOeffnen(db: WikiDb, token: string, jetzt = Date.now()): { akteur: Extract<Akteur, { art: "freigabe" }>; bereich: BereichDTO } | null {
  const b = bereichAusFreigabe(db, token, jetzt);
  if (!b) return null;
  const akteur = { art: "freigabe", bereichId: b.id } as const;
  return { akteur, bereich: bereichDto(akteur, b, jetzt) };
}

/** Zählt einen Aufruf der Leseansicht (ein Seitenaufruf, keine Datei). */
export function freigabeAufrufZaehlen(db: WikiDb, akteur: Akteur, jetzt = Date.now()): void {
  if (akteur.art !== "freigabe") return;
  aufrufZaehlen(db, akteur.bereichId, jetzt);
}

// ---------------------------------------------------------------- API-Schlüssel (Modul-Admin)

export function schluesselListe(db: WikiDb, akteur: Akteur): SchluesselDTO[] {
  mussAdmin(akteur);
  return listeSchluessel(db);
}

/** Legt einen Schlüssel an. `klartext` gibt es nur hier — die Oberfläche zeigt ihn einmal. */
export function schluesselAnlegen(db: WikiDb, akteur: Akteur, eingabe: unknown): { schluessel: SchluesselDTO; klartext: string } {
  mussAdmin(akteur);
  const e = geprueft(schluesselEingabe, eingabe);
  const vorhanden = new Set(alleBereiche(db).map((b) => b.id));
  if (e.bereichIds.some((id) => !vorhanden.has(id))) throw new WikiFehler("ungueltig", "Einen der Bereiche gibt es nicht mehr.", { bereichIds: "Einen der Bereiche gibt es nicht mehr." });
  return schreibend(db, akteur, (tx) => legeSchluesselAn(tx, randomUUID(), e, Date.now()));
}

export function schluesselWiderrufen(db: WikiDb, akteur: Akteur, schluesselId: string): void {
  mussAdmin(akteur);
  pruefeId(schluesselId);
  const ok = schreibend(db, akteur, (tx) => widerrufeSchluessel(tx, schluesselId, Date.now()));
  if (!ok) throw new WikiFehler("nicht_gefunden", "Diesen Schlüssel gibt es nicht oder er ist schon widerrufen.");
}

// ---------------------------------------------------------------- Gruppen (Modul-Admin, WIKI-3; nie API/MCP)

export function gruppenVerwalten(db: WikiDb, akteur: Akteur): GruppeDTO[] {
  mussAdmin(akteur);
  return gruppenMitMitgliedern(db);
}

function gruppeZeile(db: WikiDb, gruppeId: unknown): typeof gruppen.$inferSelect {
  pruefeId(gruppeId, GRUPPE_FEHLT);
  const g = db.select().from(gruppen).where(eq(gruppen.id, gruppeId)).get();
  if (!g) throw new WikiFehler("nicht_gefunden", GRUPPE_FEHLT);
  return g;
}

/** Ein Name gilt einmal, ohne Rücksicht auf Groß- und Kleinschreibung. */
function pruefeGruppenName(tx: WikiDb, name: string, ausser?: string): void {
  const gleich = tx.select({ id: gruppen.id }).from(gruppen).where(sql`lower(${gruppen.name}) = lower(${name})`).all().filter((g) => g.id !== ausser);
  if (gleich.length > 0) throw new WikiFehler("ungueltig", "Diese Gruppe gibt es schon.", { name: "Diese Gruppe gibt es schon." });
}

export function gruppeAnlegen(db: WikiDb, akteur: Akteur, eingabe: unknown): { id: string } {
  mussAdmin(akteur);
  const e = geprueft(gruppeEingabe, eingabe);
  return schreibend(db, akteur, (tx) => {
    pruefeGruppenName(tx, e.name);
    const jetzt = Date.now();
    const m = tx.select({ m: max(gruppen.sortierung) }).from(gruppen).get();
    const id = randomUUID();
    tx.insert(gruppen).values({ id, name: e.name, sortierung: (m?.m ?? -1) + 1, angelegtAm: jetzt, geaendertAm: jetzt }).run();
    return { id };
  });
}

export function gruppeUmbenennen(db: WikiDb, akteur: Akteur, gruppeId: string, eingabe: unknown): void {
  mussAdmin(akteur);
  const e = geprueft(gruppeEingabe, eingabe);
  const g = gruppeZeile(db, gruppeId);
  schreibend(db, akteur, (tx) => {
    pruefeGruppenName(tx, e.name, g.id);
    tx.update(gruppen).set({ name: e.name, geaendertAm: Date.now() }).where(eq(gruppen.id, g.id)).run();
  });
}

/**
 * Löscht eine Gruppe — nur, wenn kein Bereich sie nennt. Sonst verlören ihre Mitglieder dort still
 * den Zugriff.
 */
export function gruppeLoeschen(db: WikiDb, akteur: Akteur, gruppeId: string): void {
  mussAdmin(akteur);
  const g = gruppeZeile(db, gruppeId);
  schreibend(db, akteur, (tx) => {
    const genutzt = alleBereiche(tx).some((b) => b.lesen.includes(g.id) || b.schreiben.includes(g.id));
    if (genutzt) throw new WikiFehler("ungueltig", "Diese Gruppe steht noch im Zugriff eines Bereichs.");
    tx.delete(gruppen).where(eq(gruppen.id, g.id)).run();
  });
}

/** Setzt die Reihenfolge der Gruppen; nicht genannte kommen dahinter. */
export function gruppenSortieren(db: WikiDb, akteur: Akteur, ids: readonly string[]): void {
  mussAdmin(akteur);
  schreibend(db, akteur, (tx) => {
    const alle = tx.select({ id: gruppen.id }).from(gruppen).orderBy(asc(gruppen.sortierung), asc(gruppen.name)).all().map((g) => g.id);
    const reihe = [...ids.filter((id) => alle.includes(id)), ...alle.filter((id) => !ids.includes(id))];
    reihe.forEach((id, i) => tx.update(gruppen).set({ sortierung: i }).where(eq(gruppen.id, id)).run());
  });
}

/**
 * Nimmt eine Person in eine Gruppe auf. Nur wen das Wiki (`personen`) oder das Verzeichnis kennt — eine frei
 * getippte Kennung griffe nie. Das Verzeichnis fragt die Action erst nach der Rechteprüfung ab.
 */
export function mitgliedHinzufuegen(db: WikiDb, akteur: Akteur, eingabe: unknown, verzeichnis: DirectoryResult): { name: string } {
  mussAdmin(akteur);
  const e = geprueft(mitgliedEingabe, eingabe);
  const g = gruppeZeile(db, e.gruppeId);
  const name = nameZu(db, e.nutzer, verzeichnis);
  if (name === null) throw new WikiFehler("ungueltig", "Diese Person ist unbekannt. Sie muss das Wiki einmal geöffnet haben.");
  schreibend(db, akteur, (tx) => {
    tx.insert(gruppenMitglieder).values({ gruppeId: g.id, nutzer: e.nutzer, name, angelegtAm: Date.now() }).onConflictDoNothing().run();
  });
  return { name };
}

export function mitgliedEntfernen(db: WikiDb, akteur: Akteur, eingabe: unknown): void {
  mussAdmin(akteur);
  const e = geprueft(mitgliedEingabe, eingabe);
  const g = gruppeZeile(db, e.gruppeId);
  schreibend(db, akteur, (tx) => {
    tx.delete(gruppenMitglieder).where(and(eq(gruppenMitglieder.gruppeId, g.id), eq(gruppenMitglieder.nutzer, e.nutzer))).run();
  });
}
