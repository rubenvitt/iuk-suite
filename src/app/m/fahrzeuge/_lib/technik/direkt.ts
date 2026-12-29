/**
 * MANGEL DIREKT MELDEN (IDA-490, Etappe 3), ohne Check: neue Mängel und Ergänzungen zu offenen Meldungen in EINER
 * Transaktion. Drei Wege führen hierher (Konto, Übergang aus dem Lagerbuch, Meldelink); wer an welchem Fahrzeug darf,
 * entscheidet die Route (`zugriff.ts#darfFahrzeugMelden`), hier gilt: Fahrzeug im Bestand, Punkt an diesem Fahrzeug,
 * Meldung gehört zu diesem Fahrzeug — alles aus der Datenbank. Idempotent je Vorgang. Kein `"use client"`.
 */
import { eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb } from "../../_db/client";
import { fahrzeugmeldung, meldungsergaenzung } from "../../_db/schema";
import { listeFahrzeuge, NichtGefunden } from "../daten";
import { fahrzeugTitel } from "../akte/anzeige";
import { ergaenze, ladeCheckKontext } from "./check";
import { speichereMeldungen, TechnikFehler } from "./daten";
import { mangelTitel } from "./katalog";
import type { DirektEingabe, MeldeKontext, NeueMeldung } from "./typen";

/** Die Fahrzeuge im Dienst zum Wählen. */
export const meldeFahrzeuge = (db: FahrzeugeDb): { id: string; titel: string }[] =>
  listeFahrzeuge(db).filter((f) => f.aktiv).map((f) => ({ id: f.id, titel: fahrzeugTitel(f) }));

/**
 * Was die Meldeseite braucht. `knapp` (Meldelink, kein Konto und keine Karte): bekannte Mängel nur mit ihrer
 * Kurzfassung, ohne Beschreibung, Schadensstelle und Fotos, und der Status ohne Begründung.
 */
export function ladeMeldeKontext(db: FahrzeugeDb, stammId: string, knapp: boolean): MeldeKontext | null {
  const k = ladeCheckKontext(db, stammId);
  if (!k) return null;
  return {
    stammId: k.stammId, titel: k.titel, kennzeichen: k.kennzeichen,
    einsatz: knapp ? { ...k.einsatz, text: null } : k.einsatz,
    kategorien: k.vorlage.map((x) => ({
      schluessel: x.schluessel, titel: x.titel,
      punkte: x.punkte.map((p) => ({ schluessel: p.schluessel, titel: mangelTitel(p.schluessel) ?? p.titel })),
    })),
    bekannt: knapp ? k.bekannt.map((b) => ({ ...b, beschreibung: b.kurz, schadensstelle: null, fotos: 0 })) : k.bekannt,
  };
}

/** Ist dieser Vorgang schon geschrieben (Meldung oder Ergänzung)? Gehört er einem anderen Fahrzeug, ist das ein Fehler. */
export function direktVorhanden(db: Pick<FahrzeugeDb, "select">, vorgangId: string, stammId: string): boolean {
  const z = db.select({ stammId: fahrzeugmeldung.stammId }).from(fahrzeugmeldung).where(eq(fahrzeugmeldung.vorgangId, vorgangId)).get()
    ?? db.select({ stammId: fahrzeugmeldung.stammId }).from(meldungsergaenzung)
      .innerJoin(fahrzeugmeldung, eq(fahrzeugmeldung.id, meldungsergaenzung.meldungId)).where(eq(meldungsergaenzung.vorgangId, vorgangId)).get();
  if (!z) return false;
  if (z.stammId !== stammId) throw new TechnikFehler("Die Meldung kam nicht vollständig an. Bitte noch einmal senden.");
  return true;
}

export function speichereDirektmeldung(
  db: FahrzeugeDb, e: DirektEingabe, vorab: ReadonlyMap<string, string> = new Map(), jetzt = new Date(),
): { schon: boolean; meldungen: string[] } {
  if (direktVorhanden(db, e.vorgangId, e.stammId)) return { schon: true, meldungen: [] };
  const kontext = ladeCheckKontext(db, e.stammId);
  if (!kontext) throw new NichtGefunden();
  const punkte = new Map(kontext.vorlage.flatMap((k) => k.punkte.map((p) => [p.schluessel, { kategorie: k.schluessel, titel: p.titel }] as const)));

  const neu: NeueMeldung[] = [];
  const dazu: { schluessel: string; meldungId: string; beobachtung: string; fotos: number }[] = [];
  const gesehen = new Set<string>();
  for (const { punkt, mangel: m } of e.eintraege) {
    const feld = `mangel.${m.schluessel}`;
    if (gesehen.has(m.schluessel)) throw new TechnikFehler("Ein Mangel steht doppelt in der Meldung.", feld);
    gesehen.add(m.schluessel);
    const p = punkt === null ? null : punkte.get(punkt);
    if (p === undefined) throw new TechnikFehler("Diesen Punkt gibt es bei diesem Fahrzeug nicht.", feld);
    if (m.art === "neu") {
      if (!m.beschreibung.trim()) throw new TechnikFehler("Beschreibung fehlt.", feld);
      neu.push({
        position: neu.length, id: vorab.get(m.schluessel) ?? nanoid(), kategorie: p?.kategorie ?? null, punkt, punktTitel: p?.titel ?? null,
        beschreibung: m.beschreibung, schadensstelle: m.schadensstelle.trim() || null, einschaetzung: m.einschaetzung, fotos: m.fotos,
      });
      continue;
    }
    if (!m.beobachtung.trim()) throw new TechnikFehler("Beschreibung fehlt.", feld);
    if (dazu.some((x) => x.meldungId === m.meldungId)) throw new TechnikFehler("Diese Meldung ist schon gewählt.", feld);
    dazu.push({ schluessel: m.schluessel, meldungId: m.meldungId, beobachtung: m.beobachtung.trim(), fotos: m.fotos });
  }

  return db.transaction((tx) => {
    const da = new Map(dazu.length === 0 ? [] : tx.select({ id: fahrzeugmeldung.id, stammId: fahrzeugmeldung.stammId, status: fahrzeugmeldung.status })
      .from(fahrzeugmeldung).where(inArray(fahrzeugmeldung.id, dazu.map((x) => x.meldungId))).all().map((z) => [z.id, z]));
    for (const x of dazu) {
      const z = da.get(x.meldungId);
      if (!z || z.stammId !== e.stammId) throw new TechnikFehler("Diese Meldung gehört nicht zu diesem Fahrzeug.", `mangel.${x.schluessel}`);
      if (z.status === "erledigt") throw new TechnikFehler("Diese Meldung ist inzwischen erledigt. Wähl „Neuer Mangel“.", `mangel.${x.schluessel}`);
      ergaenze(tx, {
        id: vorab.get(x.schluessel) ?? nanoid(), meldungId: x.meldungId, name: e.name.trim(), beobachtung: x.beobachtung,
        fotos: x.fotos, checkId: null, vorgangId: e.vorgangId,
      }, "Ergänzt", jetzt);
    }
    const r = neu.length === 0 ? [] : speichereMeldungen(tx, { stammId: e.stammId, vorgangId: e.vorgangId, herkunft: "direkt", name: e.name, meldungen: neu }, jetzt).neu;
    return { schon: false, meldungen: r };
  });
}
