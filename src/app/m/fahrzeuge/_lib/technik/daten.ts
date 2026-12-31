/**
 * Lesen und Schreiben von Meldungen, Einsatzbereitschaft und Checks (IDA-490). Die Regeln stehen in
 * `regeln.ts`; hier steht, was in der Datenbank liegt und was beim Schreiben gilt. Kein `"use client"`.
 *
 * ZUGEHÖRIGKEIT KOMMT AUS DER DATENBANK: eine Meldung oder ein Check bestimmt sein Fahrzeug selbst
 * (`stamm_id`), nie ein URL-Parameter (`CLAUDE.md`, „Zugriffsschutz“). `jetzt` und `heute` kommen als
 * Parameter herein, damit die Regeln ohne Uhr prüfbar sind. Jede Schreibfunktion läuft in einer Transaktion.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb, FahrzeugeSchreiber } from "../../_db/client";
import {
  einsatzwechsel, fahrzeugmeldung, meldungsergaenzung, meldungsverknuepfung, meldungsverlauf, stammfahrzeug, technikcheck,
} from "../../_db/schema";
import { fahrzeugTitel } from "../akte/anzeige";
import { tagInZone } from "../akte/heute";
import { NichtGefunden } from "../daten";
import { punktTitel as katalogTitel } from "./katalog";
import { einsatzNachMeldung, einsatzVerlauf, kurzText, pruefeEinsatzWechsel, pruefeMeldungAenderung } from "./regeln";
import {
  ERGEBNISSE, istEinsatzStatus,
  type CheckDetail, type CheckFilter, type CheckZeile, type EinsatzEingabe, type EinsatzStatus, type Herkunft, type KmHinweis,
  type MeldungDetail, type MeldungEingabe, type MeldungFilter, type MeldungZeile, type NeueMeldung, type OffeneMeldung,
  type PunktErgebnis, type VorlageKategorie, type Zeitraum,
} from "./typen";

/** Erwartbare Fehler: der Satz geht an die Person, `feld` an das Formularfeld. */
export class TechnikFehler extends Error {
  constructor(satz: string, readonly feld: string | null = null) {
    super(satz);
  }
}

export class MeldungNichtGefunden extends TechnikFehler {
  constructor() {
    super("Diese Meldung gibt es nicht mehr.");
  }
}

type Tx = Parameters<Parameters<FahrzeugeDb["transaction"]>[0]>[0];
/** In einer Transaktion schreiben — auf einer schon laufenden als Sicherungspunkt (Etappe 2 ruft aus dem Check). */
const transaktion = <T>(db: FahrzeugeSchreiber, fn: (tx: Tx) => T): T => (db as FahrzeugeDb).transaction(fn);

type Leser = FahrzeugeSchreiber;

/* ---------- Gemeinsames ---------- */

/** Titel aller Fahrzeuge, auch gelöschter: ihre Meldungen und Checks bleiben lesbar. */
function titelJeFahrzeug(db: Leser, ids?: readonly string[]): Map<string, string> {
  const q = db.select({ id: stammfahrzeug.id, typ: stammfahrzeug.typ, funkkenner: stammfahrzeug.funkkenner, funkrufname: stammfahrzeug.funkrufname }).from(stammfahrzeug);
  const zeilen = ids ? (ids.length === 0 ? [] : q.where(inArray(stammfahrzeug.id, [...new Set(ids)])).all()) : q.all();
  return new Map(zeilen.map((z) => [z.id, fahrzeugTitel(z)]));
}

/** Liegt der Zeitpunkt im Zeitraum? Tage in der Suite-Zone, beide Grenzen eingeschlossen. */
function imZeitraum(am: Date, z: Zeitraum): boolean {
  if (!z.von && !z.bis) return true;
  const tag = tagInZone(am.getTime());
  return (!z.von || tag >= z.von) && (!z.bis || tag <= z.bis);
}

function findeFahrzeug(tx: Leser, stammId: string) {
  const f = tx.select({ id: stammfahrzeug.id, status: stammfahrzeug.einsatzStatus, text: stammfahrzeug.einsatzText, seit: stammfahrzeug.einsatzSeit, werkstattSeit: stammfahrzeug.werkstattSeit }).from(stammfahrzeug)
    .where(and(eq(stammfahrzeug.id, stammId), isNull(stammfahrzeug.geloeschtAm))).get();
  if (!f) return null;
  return { id: f.id, status: istEinsatzStatus(f.status) ? f.status : ("einsatzbereit" as EinsatzStatus), text: f.text, seit: f.seit, werkstattSeit: f.werkstattSeit };
}

function holeFahrzeug(tx: Leser, stammId: string) {
  const f = findeFahrzeug(tx, stammId);
  if (!f) throw new NichtGefunden();
  return f;
}

function schreibeWechsel(tx: Tx, w: { stammId: string; von: EinsatzStatus; nach: EinsatzStatus; text: string | null; name: string; meldungId: string | null; bestaetigt: boolean }, jetzt: Date): void {
  tx.insert(einsatzwechsel).values({ id: nanoid(), ...w, am: jetzt }).run();
  tx.update(stammfahrzeug).set({ einsatzStatus: w.nach, einsatzText: w.text, einsatzSeit: jetzt }).where(eq(stammfahrzeug.id, w.stammId)).run();
}

const verlauf = (tx: Tx, meldungId: string, name: string, was: string, jetzt: Date): void => {
  tx.insert(meldungsverlauf).values({ id: nanoid(), meldungId, name, was, am: jetzt }).run();
};

/* ---------- Einsatzbereitschaft ---------- */

/**
 * Setzt die Einsatzbereitschaft von Hand (Verwaltung). Prüft Text und Bestätigung (`pruefeEinsatzWechsel`);
 * ein Wechsel ohne Änderung (gleicher Status, gleicher Text) schreibt nichts und liefert `false`.
 */
export function setzeEinsatz(db: FahrzeugeSchreiber, stammId: string, e: EinsatzEingabe, jetzt = new Date()): boolean {
  return transaktion(db, (tx) => {
    const f = holeFahrzeug(tx, stammId);
    const p = pruefeEinsatzWechsel(f.status, e);
    if (!p.ok) throw new TechnikFehler(p.fehler, p.feld);
    if (f.status === e.status && (f.text ?? null) === p.text) return false;
    const freigabe = f.status === "nicht_einsatzbereit" && e.status !== "nicht_einsatzbereit";
    schreibeWechsel(tx, { stammId, von: f.status, nach: e.status, text: p.text, name: e.name.trim(), meldungId: null, bestaetigt: freigabe && e.bestaetigt }, jetzt);
    return true;
  });
}

/** Stellt ein Fahrzeug in die Werkstatt oder holt es zurück (IDA-495). Der Status darunter bleibt. `false` = nichts geändert. */
export function setzeWerkstatt(db: FahrzeugeSchreiber, stammId: string, drin: boolean, jetzt = new Date()): boolean {
  return transaktion(db, (tx) => {
    holeFahrzeug(tx, stammId);
    return tx.update(stammfahrzeug).set({ werkstattSeit: drin ? jetzt : null })
      .where(and(eq(stammfahrzeug.id, stammId), drin ? isNull(stammfahrzeug.werkstattSeit) : isNotNull(stammfahrzeug.werkstattSeit))).run().changes > 0;
  });
}

/**
 * Der Stand vor den Meldungen: die letzten Wechsel rückwärts, solange Meldungen sie ausgelöst haben.
 * `durchMeldung: false` = den jetzigen Status hat jemand von Hand gesetzt; Vorschlag ist dann einsatzbereit.
 */
function standVorMeldungen(db: Leser, stammId: string): { status: EinsatzStatus; text: string | null; durchMeldung: boolean } {
  // `am` ist sekundengenau, eine Sendung kann zweimal wechseln: die Schreibfolge entscheidet.
  const wechsel = db.select().from(einsatzwechsel).where(eq(einsatzwechsel.stammId, stammId)).orderBy(desc(sql`rowid`)).all();
  const n = wechsel.findIndex((w) => w.meldungId === null || w.nach === "einsatzbereit");
  const kette = n === -1 ? wechsel : wechsel.slice(0, n);
  const erster = kette.at(-1);
  if (!erster || !istEinsatzStatus(erster.von) || erster.von === "einsatzbereit") return { status: "einsatzbereit", text: null, durchMeldung: erster !== undefined };
  return { status: erster.von, text: wechsel[kette.length]?.text ?? null, durchMeldung: true };
}

/* ---------- Meldungen schreiben ---------- */

export interface MeldungSendung {
  stammId: string;
  /** Kennung der Sendung; mit `position` je Mangel eindeutig. Dieselbe Sendung zweimal schreibt nichts Neues. */
  vorgangId: string;
  herkunft: Herkunft;
  /** Wer meldet. */
  name: string;
  /** Der Check, aus dem die Meldungen kommen (Verknüpfung `neu`); er muss schon geschrieben sein. */
  checkId?: string | null;
  meldungen: readonly NeueMeldung[];
}

export interface MeldungErgebnis {
  /** Die Kennungen je Position der Sendung, auch der schon vorhandenen. */
  ids: string[];
  /** Nur die in diesem Aufruf neu geschriebenen. */
  neu: string[];
  /** Der Status, den diese Sendung gesetzt hat; `null` = kein Wechsel. */
  einsatz: EinsatzStatus | null;
}

/**
 * Schreibt neue Mängel eines Vorgangs und wendet in derselben Transaktion die Regel Einschätzung →
 * Einsatzbereitschaft an (`einsatzNachMeldung`). Idempotent je `vorgangId` + `position`: eine schon
 * geschriebene Position bleibt, wie sie ist, und löst keinen Wechsel mehr aus. Jede neue Meldung bekommt
 * „Gemeldet“ in den Verlauf; die, die den Status wechselt, zusätzlich den Wechsel.
 */
export function speichereMeldungen(db: FahrzeugeSchreiber, s: MeldungSendung, jetzt = new Date()): MeldungErgebnis {
  const name = s.name.trim();
  // Im Check ist der Name keine Pflicht; „ohne Namen“ steht als leere Zeichenkette in der Datenbank.
  if (!name && s.herkunft === "direkt") throw new TechnikFehler("Name fehlt.", "name");
  const positionen = new Set(s.meldungen.map((m) => m.position));
  if (positionen.size !== s.meldungen.length) throw new Error("Eine Position steht doppelt in der Sendung.");
  for (const m of s.meldungen) if (!m.beschreibung.trim()) throw new TechnikFehler("Beschreibung fehlt.", `meldungen.${m.position}.beschreibung`);
  return transaktion(db, (tx) => {
    const f = holeFahrzeug(tx, s.stammId);
    const da = new Map(tx.select({ id: fahrzeugmeldung.id, position: fahrzeugmeldung.position, stammId: fahrzeugmeldung.stammId })
      .from(fahrzeugmeldung).where(eq(fahrzeugmeldung.vorgangId, s.vorgangId)).all().map((z) => {
        // Ein Vorgang gehört zu genau einem Fahrzeug; eine fremde Sendung mit derselben Kennung ist ein Fehler, kein Treffer.
        if (z.stammId !== s.stammId) throw new Error("Dieser Vorgang gehört zu einem anderen Fahrzeug.");
        return [z.position, z.id] as const;
      }));
    let status = f.status;
    let einsatz: EinsatzStatus | null = null;
    const ids: string[] = [];
    const neu: string[] = [];
    for (const m of [...s.meldungen].sort((a, b) => a.position - b.position)) {
      const vorhanden = da.get(m.position);
      if (vorhanden) { ids.push(vorhanden); continue; }
      const id = m.id ?? nanoid();
      const beschreibung = m.beschreibung.trim();
      tx.insert(fahrzeugmeldung).values({
        id, stammId: s.stammId, vorgangId: s.vorgangId, position: m.position, herkunft: s.herkunft,
        kategorie: m.kategorie, punkt: m.punkt, punktTitel: m.punktTitel ?? katalogTitel(m.kategorie, m.punkt),
        beschreibung, schadensstelle: m.schadensstelle?.trim() || null, einschaetzung: m.einschaetzung,
        name, gemeldetAm: jetzt, fotos: m.fotos,
      }).run();
      if (s.checkId) tx.insert(meldungsverknuepfung).values({ meldungId: id, checkId: s.checkId, art: "neu" }).run();
      verlauf(tx, id, name, "Gemeldet", jetzt);
      const nach = einsatzNachMeldung(status, m.einschaetzung);
      if (nach) {
        schreibeWechsel(tx, { stammId: s.stammId, von: status, nach, text: kurzText(beschreibung), name, meldungId: id, bestaetigt: false }, jetzt);
        verlauf(tx, id, name, einsatzVerlauf(nach), jetzt);
        status = nach;
        einsatz = nach;
      }
      ids.push(id);
      neu.push(id);
    }
    return { ids, neu, einsatz };
  });
}

const hatOffene = (db: Leser, stammId: string): boolean => offeneMeldungen(db, [stammId]).size > 0;

function nachLetztemMangel(tx: Tx, f: { id: string; status: EinsatzStatus }): { status: EinsatzStatus; text: string | null } | null {
  if (f.status !== "ungeklaert" || hatOffene(tx, f.id)) return null;
  const vor = standVorMeldungen(tx, f.id);
  return vor.durchMeldung ? vor : null;
}

function neuGeoeffnet(status: EinsatzStatus, m: Pick<MeldungRoh, "einschaetzung" | "beschreibung">): { status: EinsatzStatus; text: string } | null {
  const nach = einsatzNachMeldung(status, m.einschaetzung);
  return nach && { status: nach, text: kurzText(m.beschreibung) };
}

/**
 * Bearbeiten in der Verwaltung: Status, Zuständig, Notizen, Maßnahme und Datum. Jede Änderung schreibt
 * einen Satz je Feld mit Name und Zeit in den Verlauf. Ist damit der letzte Mangel erledigt, geht ein
 * `ungeklaert`, das eine Meldung gesetzt hat, von selbst zurück (IDA-495); eine Sperre und jeder von Hand
 * gesetzte Status bleiben (`freigabe` in `ladeMeldung`). Wieder geöffnet wirkt sie wie neu gemeldet.
 * Liefert `false`, wenn sich nichts geändert hat.
 */
export function bearbeiteMeldung(db: FahrzeugeSchreiber, meldungId: string, e: MeldungEingabe, name: string, heute: string, jetzt = new Date()): boolean {
  return transaktion(db, (tx) => {
    const alt = tx.select().from(fahrzeugmeldung).where(eq(fahrzeugmeldung.id, meldungId)).get();
    if (!alt) throw new MeldungNichtGefunden();
    const p = pruefeMeldungAenderung(alt, e, heute);
    if (!p.ok) throw new TechnikFehler(p.fehler, p.feld);
    if (p.saetze.length === 0) return false;
    tx.update(fahrzeugmeldung).set(p.neu).where(eq(fahrzeugmeldung.id, meldungId)).run();
    for (const was of p.saetze) verlauf(tx, meldungId, name, was, jetzt);
    if ((alt.status === "erledigt") !== (e.status === "erledigt")) {
      const f = findeFahrzeug(tx, alt.stammId);
      const ziel = f && (e.status === "erledigt" ? nachLetztemMangel(tx, f) : neuGeoeffnet(f.status, alt));
      if (f && ziel) {
        schreibeWechsel(tx, { stammId: f.id, von: f.status, nach: ziel.status, text: ziel.text, name, meldungId, bestaetigt: false }, jetzt);
        verlauf(tx, meldungId, name, einsatzVerlauf(ziel.status), jetzt);
      }
    }
    return true;
  });
}

/* ---------- Meldungen lesen ---------- */

type MeldungRoh = typeof fahrzeugmeldung.$inferSelect;

const alsZeile = (z: MeldungRoh, titel: ReadonlyMap<string, string>): MeldungZeile => ({
  id: z.id, stammId: z.stammId, fahrzeug: titel.get(z.stammId) ?? "—", gemeldetAm: z.gemeldetAm.toISOString(), herkunft: z.herkunft,
  punktTitel: z.punktTitel, kurz: kurzText(z.beschreibung), status: z.status, einschaetzung: z.einschaetzung, zustaendig: z.zustaendig,
});

/** Die Meldungsliste, neueste zuerst; gefiltert nach Fahrzeug, Status und Zeitraum (Tag der Meldung). */
export function listeMeldungen(db: Leser, f: MeldungFilter = {}): MeldungZeile[] {
  const bedingungen: SQL[] = [];
  if (f.fahrzeug) bedingungen.push(eq(fahrzeugmeldung.stammId, f.fahrzeug));
  if (f.status) bedingungen.push(eq(fahrzeugmeldung.status, f.status));
  const zeilen = db.select().from(fahrzeugmeldung).where(and(...bedingungen))
    .orderBy(desc(fahrzeugmeldung.gemeldetAm), desc(fahrzeugmeldung.vorgangId), asc(fahrzeugmeldung.position)).all()
    .filter((z) => imZeitraum(z.gemeldetAm, f));
  const titel = titelJeFahrzeug(db, zeilen.map((z) => z.stammId));
  return zeilen.map((z) => alsZeile(z, titel));
}

/** Offene und in Bearbeitung befindliche Meldungen je Fahrzeug, älteste zuerst — die orangen Stichpunkte. */
export function offeneMeldungen(db: Leser, stammIds?: readonly string[]): Map<string, OffeneMeldung[]> {
  const bedingungen: SQL[] = [inArray(fahrzeugmeldung.status, ["offen", "in_bearbeitung"])];
  if (stammIds) {
    if (stammIds.length === 0) return new Map();
    bedingungen.push(inArray(fahrzeugmeldung.stammId, [...stammIds]));
  }
  const zeilen = db.select({ id: fahrzeugmeldung.id, stammId: fahrzeugmeldung.stammId, beschreibung: fahrzeugmeldung.beschreibung, status: fahrzeugmeldung.status })
    .from(fahrzeugmeldung).where(and(...bedingungen)).orderBy(asc(fahrzeugmeldung.gemeldetAm), asc(fahrzeugmeldung.position)).all();
  const karte = new Map<string, OffeneMeldung[]>();
  for (const z of zeilen) {
    if (z.status === "erledigt") continue;
    const liste = karte.get(z.stammId) ?? [];
    liste.push({ id: z.id, kurz: kurzText(z.beschreibung), status: z.status });
    karte.set(z.stammId, liste);
  }
  return karte;
}

/** Eine Meldung mit Ergänzungen, verknüpften Checks und Verlauf; `null`, wenn es sie nicht gibt. */
export function ladeMeldung(db: Leser, meldungId: string): MeldungDetail | null {
  const z = db.select().from(fahrzeugmeldung).where(eq(fahrzeugmeldung.id, meldungId)).get();
  if (!z) return null;
  const fahrzeug = findeFahrzeug(db, z.stammId);
  const steht = fahrzeug && (fahrzeug.status === "nicht_einsatzbereit" || fahrzeug.status === "ungeklaert");
  const vor = steht && z.status === "erledigt" && !hatOffene(db, z.stammId) ? standVorMeldungen(db, z.stammId) : null;
  const ergaenzungen = db.select().from(meldungsergaenzung).where(eq(meldungsergaenzung.meldungId, meldungId)).orderBy(asc(meldungsergaenzung.am)).all();
  const verknuepfungen = db.select({
    checkId: meldungsverknuepfung.checkId, art: meldungsverknuepfung.art,
    checkArt: technikcheck.art, abgeschlossenAm: technikcheck.abgeschlossenAm, name: technikcheck.name,
  }).from(meldungsverknuepfung).innerJoin(technikcheck, eq(technikcheck.id, meldungsverknuepfung.checkId))
    .where(eq(meldungsverknuepfung.meldungId, meldungId)).orderBy(asc(technikcheck.abgeschlossenAm)).all();
  const eintraege = db.select().from(meldungsverlauf).where(eq(meldungsverlauf.meldungId, meldungId)).orderBy(asc(meldungsverlauf.am)).all();
  return {
    ...alsZeile(z, titelJeFahrzeug(db, [z.stammId])),
    kategorie: z.kategorie, punkt: z.punkt, beschreibung: z.beschreibung, schadensstelle: z.schadensstelle,
    notizen: z.notizen, massnahme: z.massnahme, erledigtAm: z.erledigtAm, name: z.name, fotos: z.fotos,
    fahrzeugDa: fahrzeug !== null,
    einsatz: fahrzeug && {
      status: fahrzeug.status, text: fahrzeug.text, seit: fahrzeug.seit?.toISOString() ?? null,
      ...(fahrzeug.werkstattSeit ? { werkstattSeit: fahrzeug.werkstattSeit.toISOString() } : {}),
    },
    freigabe: vor && { status: vor.status, text: vor.text },
    ergaenzungen: ergaenzungen.map((e) => ({ id: e.id, name: e.name, am: e.am.toISOString(), beobachtung: e.beobachtung, fotos: e.fotos, checkId: e.checkId })),
    verknuepfungen: verknuepfungen.map((v) => ({ ...v, abgeschlossenAm: v.abgeschlossenAm.toISOString() })),
    verlauf: eintraege.map((v) => ({ id: v.id, am: v.am.toISOString(), name: v.name, was: v.was })),
  };
}

/* ---------- Checks lesen ---------- */

type CheckRoh = typeof technikcheck.$inferSelect;

const istObjekt = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Ergebnisse aus der JSON-Spalte; was nicht passt, fällt weg (von Hand geändert). */
function alsErgebnisse(roh: unknown): PunktErgebnis[] {
  if (!Array.isArray(roh)) return [];
  return roh.filter((e): e is PunktErgebnis => istObjekt(e) && typeof e.punkt === "string" && (ERGEBNISSE as readonly unknown[]).includes(e.ergebnis));
}

function alsVorlage(roh: unknown): VorlageKategorie[] {
  if (!Array.isArray(roh)) return [];
  return roh.filter((k): k is VorlageKategorie => istObjekt(k) && typeof k.schluessel === "string" && typeof k.titel === "string" && Array.isArray(k.punkte))
    .map((k) => ({ ...k, punkte: k.punkte.filter((p) => istObjekt(p) && typeof p.schluessel === "string" && typeof p.titel === "string") }));
}

/** Punkte mit Mangel oder „fehlt“. */
export const zaehleMaengel = (ergebnisse: readonly PunktErgebnis[]): number =>
  ergebnisse.filter((e) => e.ergebnis === "mangel" || e.ergebnis === "fehlt").length;

const alsCheckZeile = (z: CheckRoh, titel: ReadonlyMap<string, string>): CheckZeile => ({
  id: z.id, stammId: z.stammId, fahrzeug: titel.get(z.stammId) ?? "—", art: z.art, name: z.name,
  abgeschlossenAm: z.abgeschlossenAm.toISOString(), km: z.km, maengel: zaehleMaengel(alsErgebnisse(z.ergebnisse)),
});

/** Die Check-Historie, neueste zuerst; gefiltert nach Fahrzeug, Art und Zeitraum (Tag des Abschlusses). */
export function listeChecks(db: Leser, f: CheckFilter = {}, anzahl?: number): CheckZeile[] {
  const bedingungen: SQL[] = [];
  if (f.fahrzeug) bedingungen.push(eq(technikcheck.stammId, f.fahrzeug));
  if (f.art) bedingungen.push(eq(technikcheck.art, f.art));
  const zeilen = db.select().from(technikcheck).where(and(...bedingungen)).orderBy(desc(technikcheck.abgeschlossenAm), desc(technikcheck.id)).all()
    .filter((z) => imZeitraum(z.abgeschlossenAm, f))
    .slice(0, anzahl);
  const titel = titelJeFahrzeug(db, zeilen.map((z) => z.stammId));
  return zeilen.map((z) => alsCheckZeile(z, titel));
}

/** Ein Check mit Vorlage, Ergebnissen und seinen Meldungen; `null`, wenn es ihn nicht gibt. */
export function ladeCheck(db: Leser, checkId: string): CheckDetail | null {
  const z = db.select().from(technikcheck).where(eq(technikcheck.id, checkId)).get();
  if (!z) return null;
  const meldungen = db.select({
    id: fahrzeugmeldung.id, beschreibung: fahrzeugmeldung.beschreibung, status: fahrzeugmeldung.status, punktTitel: fahrzeugmeldung.punktTitel,
    art: meldungsverknuepfung.art,
  }).from(meldungsverknuepfung).innerJoin(fahrzeugmeldung, eq(fahrzeugmeldung.id, meldungsverknuepfung.meldungId))
    .where(eq(meldungsverknuepfung.checkId, checkId)).orderBy(asc(fahrzeugmeldung.position)).all();
  return {
    ...alsCheckZeile(z, titelJeFahrzeug(db, [z.stammId])),
    kmVorher: z.kmVorher, kmHinweis: (z.kmHinweis ?? null) as KmHinweis | null, bemerkung: z.bemerkung,
    vorlage: alsVorlage(z.vorlage), ergebnisse: alsErgebnisse(z.ergebnisse),
    meldungen: meldungen.map((m) => ({ id: m.id, kurz: kurzText(m.beschreibung), status: m.status, punktTitel: m.punktTitel, art: m.art })),
  };
}
