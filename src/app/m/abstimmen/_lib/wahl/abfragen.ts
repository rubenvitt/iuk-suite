/**
 * Lesende Abfragen der Wahl. Nur serverseitig (Codes über `node:crypto`, `codes.ts`). Objekt-Zugehörigkeit
 * prüfen die Aufrufer (`darfVerwalten`) — diese Funktionen nehmen die Kennung, wie sie kommt.
 */
import { and, asc, count, desc, eq } from "drizzle-orm";
import type { AbstimmenDb } from "../../_db/client";
import { wahlCodes, wahlen, wahlErgebnis, wahlKandidaten, wahlUrne } from "../../_db/schema";
import { serverSchluessel } from "../geheimnis";
import type { Akteur } from "../zugang";
import { wahlArt, type WahlArt } from "./art";
import type { Ergebnis } from "./auszaehlung";
import type { ErgebnisWahl } from "./ergebnisAnzeige";
import { hashWahlcode, normalisiereWahlcode, oeffneCode } from "./codes";
import type { WahlRahmen } from "./stimmzettel";
import { effektiverStatus, type Reihenfolge, type Status } from "./zustand";

export type Kandidat = { id: string; name: string; zusatz: string | null };

export type WahlDaten = {
  id: string;
  besitzerSub: string;
  titel: string;
  beschreibung: string;
  plaetze: number;
  reihenfolge: Reihenfolge;
  /** Der geltende Zustand (`effektiverStatus`). */
  status: Status;
  /** Der gespeicherte Zustand; weicht nur bei abgelaufener Frist ab. */
  gespeicherterStatus: Status;
  frist: number | null;
  oeffentlicherSchluessel: string | null;
  beamerGeheimnis: string;
  ergebnisOeffentlich: boolean;
  erstellt: number;
  art: WahlArt;
  /** In Anzeige-Reihenfolge (alphabetisch oder wie eingegeben). */
  kandidaten: Kandidat[];
};

export const BEAMER_GEHEIMNIS_ZEICHEN = 24;
const MAX_CODE_EINGABE = 100;

/** Getippter oder verlinkter Code → kanonische Form `XXXX-XXXX-XXXX`, oder `null`. Jeder Weißraum fällt weg. */
export function leseWahlcode(roh: string): string | null {
  if (typeof roh !== "string" || roh.length > MAX_CODE_EINGABE) return null;
  return normalisiereWahlcode(roh.replace(/\s+/g, ""));
}

/** Hash eines kanonischen Codes, wie er in `wahl_codes.hash` steht. */
export async function codeHash(kanonisch: string): Promise<string> {
  return hashWahlcode(kanonisch, await serverSchluessel("code-hash"));
}

function sortiere(kandidaten: (Kandidat & { position: number })[], reihenfolge: Reihenfolge): Kandidat[] {
  const liste = [...kandidaten].sort((a, b) =>
    reihenfolge === "alphabetisch" ? a.name.localeCompare(b.name, "de") || a.position - b.position : a.position - b.position,
  );
  return liste.map(({ id, name, zusatz }) => ({ id, name, zusatz }));
}

export function ladeWahl(db: AbstimmenDb, id: string, jetzt = Date.now()): WahlDaten | null {
  const w = db.select().from(wahlen).where(eq(wahlen.id, id)).get();
  if (!w) return null;
  const roh = db
    .select({ id: wahlKandidaten.id, name: wahlKandidaten.name, zusatz: wahlKandidaten.zusatz, position: wahlKandidaten.position })
    .from(wahlKandidaten)
    .where(eq(wahlKandidaten.wahlId, id))
    .all();
  const kandidaten = sortiere(roh, w.reihenfolge);
  return {
    ...w,
    status: effektiverStatus(w, jetzt),
    gespeicherterStatus: w.status,
    art: wahlArt(kandidaten.length, w.plaetze),
    kandidaten,
  };
}

/** Rahmen für Prüfung und Zählung; Kandidatenreihenfolge = Anzeige-Reihenfolge (Gleichstände). */
export function wahlRahmen(w: Pick<WahlDaten, "art" | "kandidaten" | "plaetze">): WahlRahmen {
  return { art: w.art, kandidatenIds: w.kandidaten.map((k) => k.id), plaetze: w.plaetze };
}

export type WahlFuerCode = {
  wahlId: string;
  titel: string;
  beschreibung: string;
  art: WahlArt;
  plaetze: number;
  kandidaten: Kandidat[];
  oeffentlicherSchluessel: string | null;
  status: Status;
  codeStatus: "frei" | "benutzt" | "unbekannt" | "ungueltig";
};

/**
 * Die Wahl hinter einem Code, für den Stimmzettel. `null`, wenn der Code keine Form hat oder zu keiner
 * Wahl gehört — ein unbekannter Code verrät also keine Wahl (`codeStatus: "unbekannt"` kommt darum nicht vor).
 */
export async function wahlFuerCode(db: AbstimmenDb, code: string, jetzt = Date.now()): Promise<WahlFuerCode | null> {
  const kanonisch = leseWahlcode(code);
  if (!kanonisch) return null;
  const zeile = db
    .select({ wahlId: wahlCodes.wahlId, verbraucht: wahlCodes.verbraucht, ungueltig: wahlCodes.ungueltig })
    .from(wahlCodes)
    .where(eq(wahlCodes.hash, await codeHash(kanonisch)))
    .get();
  if (!zeile) return null;
  const w = ladeWahl(db, zeile.wahlId, jetzt);
  if (!w) return null;
  return {
    wahlId: w.id,
    titel: w.titel,
    beschreibung: w.beschreibung,
    art: w.art,
    plaetze: w.plaetze,
    kandidaten: w.kandidaten,
    oeffentlicherSchluessel: w.oeffentlicherSchluessel,
    status: w.status,
    codeStatus: zeile.ungueltig ? "ungueltig" : zeile.verbraucht ? "benutzt" : "frei",
  };
}

export type WahlUebersicht = { id: string; titel: string; status: Status; frist: number | null; erstellt: number; besitzerSub: string };

/** Eigene Wahlen; Modul-Admins sehen alle. Neueste zuerst. */
export function wahlenFuer(db: AbstimmenDb, akteur: Akteur, jetzt = Date.now()): WahlUebersicht[] {
  const zeilen = db
    .select({ id: wahlen.id, titel: wahlen.titel, status: wahlen.status, frist: wahlen.frist, erstellt: wahlen.erstellt, besitzerSub: wahlen.besitzerSub })
    .from(wahlen)
    .where(akteur.istAdmin ? undefined : eq(wahlen.besitzerSub, akteur.sub))
    .orderBy(desc(wahlen.erstellt))
    .all();
  return zeilen.map((z) => ({ ...z, status: effektiverStatus(z, jetzt) }));
}

/** Beteiligung: abgegeben = verbrauchte Codes, ausgegeben = nicht ungültig gemachte Codes. Kein Inhalt. */
export function beteiligung(db: AbstimmenDb, id: string): { abgegeben: number; ausgegeben: number } {
  const zaehle = (bedingung: ReturnType<typeof eq>) =>
    db.select({ n: count() }).from(wahlCodes).where(and(eq(wahlCodes.wahlId, id), bedingung)).get()?.n ?? 0;
  return { abgegeben: zaehle(eq(wahlCodes.verbraucht, true)), ausgegeben: zaehle(eq(wahlCodes.ungueltig, false)) };
}

/** Die Urne in Schlüsselreihenfolge (zufällig, nicht Eingangsreihenfolge). */
export function urneFuerAuszaehlung(db: AbstimmenDb, id: string): { id: string; chiffre: string }[] {
  return db.select({ id: wahlUrne.id, chiffre: wahlUrne.chiffre }).from(wahlUrne).where(eq(wahlUrne.wahlId, id)).orderBy(asc(wahlUrne.id)).all();
}

/** Codes für Druck und Liste. Verbrauchte und ungültige haben keinen Klartext mehr (`code: null`). */
export async function lesbareCodes(
  db: AbstimmenDb,
  id: string,
): Promise<{ nummer: number; code: string | null; verbraucht: boolean; ungueltig: boolean }[]> {
  const zeilen = db
    .select({ nummer: wahlCodes.nummer, lesbar: wahlCodes.lesbar, verbraucht: wahlCodes.verbraucht, ungueltig: wahlCodes.ungueltig })
    .from(wahlCodes)
    .where(eq(wahlCodes.wahlId, id))
    .orderBy(asc(wahlCodes.nummer))
    .all();
  if (zeilen.length === 0) return [];
  const schluessel = await serverSchluessel("code-lesbar");
  return zeilen.map((z) => ({
    nummer: z.nummer,
    code: z.lesbar && !z.verbraucht && !z.ungueltig ? oeffneCode(z.lesbar, schluessel) : null,
    verbraucht: z.verbraucht,
    ungueltig: z.ungueltig,
  }));
}

export type BeamerAnsicht = {
  titel: string;
  status: Status;
  art: WahlArt;
  plaetze: number;
  kandidaten: Kandidat[];
  beteiligung: { abgegeben: number; ausgegeben: number };
  ergebnis: Ergebnis | null;
};

function wahlPerGeheimnis(db: AbstimmenDb, geheimnis: string, jetzt: number): WahlDaten | null {
  if (typeof geheimnis !== "string" || geheimnis.length !== BEAMER_GEHEIMNIS_ZEICHEN) return null;
  const zeile = db.select({ id: wahlen.id }).from(wahlen).where(eq(wahlen.beamerGeheimnis, geheimnis)).get();
  return zeile ? ladeWahl(db, zeile.id, jetzt) : null;
}

/** Beamer per geheimem Link: bis „Ausgezählt" nur die Beteiligung. */
export function wahlPerBeamer(db: AbstimmenDb, geheimnis: string, jetzt = Date.now()): BeamerAnsicht | null {
  const w = wahlPerGeheimnis(db, geheimnis, jetzt);
  if (!w) return null;
  return {
    titel: w.titel,
    status: w.status,
    art: w.art,
    plaetze: w.plaetze,
    kandidaten: w.kandidaten,
    beteiligung: beteiligung(db, w.id),
    ergebnis: ergebnisFuer(db, w.id),
  };
}

/** Das Ergebnis — für niemanden vor „Ausgezählt", auch nicht für Admins. */
export function ergebnisFuer(db: AbstimmenDb, id: string): Ergebnis | null {
  const zeile = db
    .select({ status: wahlen.status, inhalt: wahlErgebnis.inhalt })
    .from(wahlen)
    .innerJoin(wahlErgebnis, eq(wahlErgebnis.wahlId, wahlen.id))
    .where(eq(wahlen.id, id))
    .get();
  if (!zeile || zeile.status !== "ausgezaehlt") return null;
  return JSON.parse(zeile.inhalt) as Ergebnis;
}

/** Was Ergebnisseite und Ergebnisbild über die Wahl brauchen (`ergebnisAnzeige.ts`). */
export function ergebnisWahl(db: AbstimmenDb, w: Pick<WahlDaten, "id" | "titel" | "art" | "plaetze" | "kandidaten">): ErgebnisWahl {
  return { titel: w.titel, art: w.art, plaetze: w.plaetze, kandidaten: w.kandidaten, ausgegeben: beteiligung(db, w.id).ausgegeben };
}

/**
 * Der öffentliche Ergebnislink `/ergebnis/<geheimnis>`: nur wenn ausgezählt UND der Schalter an ist.
 *
 * KEIN NEUES GEHEIMNIS: der Link trägt das Beamer-Geheimnis. Wer ihn hat, kann `/beamer/<geheimnis>` bilden —
 * der Beamer zeigt aber nach der Auszählung genau dieses Ergebnis, und davor ist der Schalter nicht zu setzen
 * (`ergebnisOeffentlichSetzen`). Der geteilte Link verrät also nichts, was er nicht ohnehin zeigt.
 */
export function oeffentlichesErgebnis(
  db: AbstimmenDb,
  geheimnis: string,
  jetzt = Date.now(),
): { wahl: ErgebnisWahl; ergebnis: Ergebnis } | null {
  const w = wahlPerGeheimnis(db, geheimnis, jetzt);
  if (!w || !w.ergebnisOeffentlich || w.status !== "ausgezaehlt") return null;
  const ergebnis = ergebnisFuer(db, w.id);
  return ergebnis ? { wahl: ergebnisWahl(db, w), ergebnis } : null;
}
