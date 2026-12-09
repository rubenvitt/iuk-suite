/**
 * Lesende Abfragen der Wahl. Nur serverseitig (Codes über `node:crypto`, `codes.ts`). Objekt-Zugehörigkeit
 * prüfen die Aufrufer (`darfVerwalten`) — diese Funktionen nehmen die Kennung, wie sie kommt.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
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

/** Was der Stimmzettel braucht (`stimmzettelOeffnen`): der Code in der einen Schreibweise und die offene Wahl. */
export type StimmzettelDaten = {
  code: string;
  wahlId: string;
  titel: string;
  beschreibung: string;
  art: WahlArt;
  plaetze: number;
  kandidaten: Kandidat[];
  oeffentlicherSchluessel: string;
};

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

/**
 * Codes für Druck und Liste. Verbrauchte und ungültige haben keinen Klartext mehr (`code: null`). Geht ein
 * freier Code nicht mehr auf (`AUTH_SECRET` rotiert, README „`AUTH_SECRET` rotieren"), ist er `code: null` mit
 * `unlesbar: true` — die Seite bleibt bedienbar, „Wahl schließen" geht weiter.
 */
export async function lesbareCodes(
  db: AbstimmenDb,
  id: string,
): Promise<{ nummer: number; code: string | null; verbraucht: boolean; ungueltig: boolean; unlesbar: boolean }[]> {
  const zeilen = db
    .select({ nummer: wahlCodes.nummer, lesbar: wahlCodes.lesbar, verbraucht: wahlCodes.verbraucht, ungueltig: wahlCodes.ungueltig })
    .from(wahlCodes)
    .where(eq(wahlCodes.wahlId, id))
    .orderBy(asc(wahlCodes.nummer))
    .all();
  if (zeilen.length === 0) return [];
  const schluessel = await serverSchluessel("code-lesbar");
  return zeilen.map((z) => {
    let code: string | null = null;
    let unlesbar = false;
    if (z.lesbar && !z.verbraucht && !z.ungueltig) {
      try {
        code = oeffneCode(z.lesbar, schluessel);
      } catch {
        unlesbar = true;
      }
    }
    return { nummer: z.nummer, code, verbraucht: z.verbraucht, ungueltig: z.ungueltig, unlesbar };
  });
}

/** Hinweis auf der Seite einer offenen Wahl, wenn `lesbareCodes` Codes als `unlesbar` meldet. */
export const CODES_UNLESBAR =
  "Einige Codes sind nicht mehr lesbar (Serverschlüssel geändert). Sie lassen sich weder kopieren noch drucken, und mit ihnen kann niemand mehr abstimmen. Schließen und auszählen kannst du die Wahl trotzdem.";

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

/** Länge des MAC im Ergebnislink (base64url, 192 Bit). */
const ERGEBNIS_MAC_ZEICHEN = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function ergebnisMac(wahlId: string): Promise<string> {
  return createHmac("sha256", await serverSchluessel("ergebnis")).update(`wahl:${wahlId}`).digest("base64url").slice(0, ERGEBNIS_MAC_ZEICHEN);
}

/**
 * Das Zeichen des öffentlichen Ergebnislinks: `<wahlId>-<MAC>`, MAC = HMAC-SHA-256 mit dem Server-Schlüssel
 * `abstimmen/v1/ergebnis` über die Wahl-ID. EIGENES Geheimnis, nicht das des Beamers: wer den geteilten Link
 * hat, kann daraus keine Beamer-Adresse bilden, und mit dem Schalter aus ist der Link tot. Keine Spalte nötig —
 * die ID im Zeichen findet die Wahl ohne Suche, der MAC beweist, dass die Verwaltung den Link ausgegeben hat.
 */
export async function ergebnisZeichen(wahlId: string): Promise<string> {
  return `${wahlId}-${await ergebnisMac(wahlId)}`;
}

/** Zeichen → Wahl-ID, wenn der MAC stimmt (Vergleich in konstanter Zeit, VOR jedem Datenbankzugriff). */
async function wahlIdAusErgebnisZeichen(zeichen: string): Promise<string | null> {
  if (typeof zeichen !== "string" || zeichen.length !== 36 + 1 + ERGEBNIS_MAC_ZEICHEN) return null;
  const id = zeichen.slice(0, 36);
  const mac = zeichen.slice(37);
  if (zeichen[36] !== "-" || !UUID.test(id)) return null;
  const soll = Buffer.from(await ergebnisMac(id));
  const ist = Buffer.from(mac);
  return ist.length === soll.length && timingSafeEqual(ist, soll) ? id : null;
}

/** Der öffentliche Ergebnislink `/ergebnis/<zeichen>`: nur mit gültigem Zeichen, ausgezählt UND Schalter an. */
export async function oeffentlichesErgebnis(
  db: AbstimmenDb,
  zeichen: string,
  jetzt = Date.now(),
): Promise<{ wahl: ErgebnisWahl; ergebnis: Ergebnis } | null> {
  const id = await wahlIdAusErgebnisZeichen(zeichen);
  const w = id ? ladeWahl(db, id, jetzt) : null;
  if (!w || !w.ergebnisOeffentlich || w.status !== "ausgezaehlt") return null;
  const ergebnis = ergebnisFuer(db, w.id);
  return ergebnis ? { wahl: ergebnisWahl(db, w), ergebnis } : null;
}
