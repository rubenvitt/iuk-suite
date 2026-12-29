/**
 * FRIST UND EIGENE PRÜFPUNKTE DES FUHRPARKCHECKS in der Datenbank (IDA-490, Etappe 4). Die Regeln stehen in
 * `fuhrparkRegeln.ts`. Den Check selbst schreibt `check.ts` (`art: "fuhrpark"`). Kein `"use client"`.
 */
import { and, eq, isNull, max } from "drizzle-orm";
import type { FahrzeugeDb, FahrzeugeSchreiber } from "../../_db/client";
import { fahrzeugmeldung, fuhrparkplan, stammfahrzeug, technikcheck } from "../../_db/schema";
import { fahrzeugTitel } from "../akte/anzeige";
import { tagInZone } from "../akte/heute";
import { listeFahrzeuge, NichtGefunden } from "../daten";
import { TechnikFehler } from "./daten";
import { fuhrparkStand, zusatzEingabe, type FuhrparkStand, type ZusatzKategorie } from "./fuhrparkRegeln";
import { kurzText } from "./regeln";

type Leser = Pick<FahrzeugeDb, "select">;

/** Was von Hand in der Spalte steht und nicht passt, zählt als „keine eigenen Punkte“. */
function alsZusatz(roh: unknown): ZusatzKategorie[] {
  const e = zusatzEingabe.safeParse({ kategorien: roh });
  return e.success ? e.data.kategorien : [];
}

export function ladeZusatz(db: Leser, stammId: string): ZusatzKategorie[] {
  return alsZusatz(db.select({ zusatz: fuhrparkplan.zusatz }).from(fuhrparkplan).where(eq(fuhrparkplan.stammId, stammId)).get()?.zusatz ?? []);
}

/** Der Stand der Frist je Fahrzeug, für alle, zu denen es einen Check oder einen Termin gibt. */
export function fuhrparkStaende(db: Leser, heute: string): Map<string, FuhrparkStand> {
  const letzte = new Map(db.select({ stammId: technikcheck.stammId, am: max(technikcheck.abgeschlossenAm) }).from(technikcheck)
    .where(eq(technikcheck.art, "fuhrpark")).groupBy(technikcheck.stammId).all().flatMap((z) => (z.am ? [[z.stammId, tagInZone(z.am.getTime())] as const] : [])));
  const termine = new Map(db.select({ stammId: fuhrparkplan.stammId, termin: fuhrparkplan.termin }).from(fuhrparkplan).all().map((z) => [z.stammId, z.termin]));
  return new Map([...new Set([...letzte.keys(), ...termine.keys()])].map((id) => [id, fuhrparkStand(letzte.get(id) ?? null, termine.get(id) ?? null, heute)]));
}

export const standVon = (staende: ReadonlyMap<string, FuhrparkStand>, stammId: string, heute: string): FuhrparkStand =>
  staende.get(stammId) ?? fuhrparkStand(null, null, heute);

function pruefeFahrzeug(db: Leser, stammId: string): void {
  if (!db.select({ id: stammfahrzeug.id }).from(stammfahrzeug).where(and(eq(stammfahrzeug.id, stammId), isNull(stammfahrzeug.geloeschtAm))).get()) throw new NichtGefunden();
}

/** Den ersten Termin setzen. Nach dem ersten Fuhrparkcheck rechnet die Frist selbst, dann geht es nicht mehr. */
export function setzeTermin(db: FahrzeugeSchreiber, stammId: string, termin: string): void {
  (db as FahrzeugeDb).transaction((tx) => {
    pruefeFahrzeug(tx, stammId);
    const da = tx.select({ id: technikcheck.id }).from(technikcheck).where(and(eq(technikcheck.stammId, stammId), eq(technikcheck.art, "fuhrpark"))).limit(1).get();
    if (da) throw new TechnikFehler("Es gibt schon einen Fuhrparkcheck. Der nächste Termin folgt aus dem letzten Abschluss.", "termin");
    tx.insert(fuhrparkplan).values({ stammId, termin }).onConflictDoUpdate({ target: fuhrparkplan.stammId, set: { termin } }).run();
  });
}

/** Die eigenen Kategorien und Punkte ersetzen; gilt für neue Checks, alte tragen ihre Fassung selbst. */
export function speichereZusatz(db: FahrzeugeSchreiber, stammId: string, zusatz: ZusatzKategorie[]): void {
  (db as FahrzeugeDb).transaction((tx) => {
    pruefeFahrzeug(tx, stammId);
    tx.insert(fuhrparkplan).values({ stammId, zusatz }).onConflictDoUpdate({ target: fuhrparkplan.stammId, set: { zusatz } }).run();
  });
}

export interface Aufgabe {
  id: string;
  titel: string;
  text: string;
  href: string;
}
export interface Aufgabenliste {
  schluessel: "ungeklaert" | "ohne_zustaendig" | "fuhrparkcheck";
  titel: string;
  eintraege: Aufgabe[];
}

/**
 * Die Aufgaben für den Fuhrpark: ungeklärte Einsatzbereitschaft, unerledigte Meldungen ohne Zuständigkeit und
 * Fuhrparkchecks, die überfällig sind oder in den nächsten 30 Tagen anstehen. Nur Listen mit Einträgen; Fahrzeuge
 * außer Dienst haben keine Frist.
 */
export function aufgaben(db: FahrzeugeDb, heute: string): Aufgabenliste[] {
  const fahrzeuge = listeFahrzeuge(db);
  const je = new Map(fahrzeuge.map((f) => [f.id, f]));
  const staende = fuhrparkStaende(db, heute);
  const meldungen = db.select().from(fahrzeugmeldung).where(isNull(fahrzeugmeldung.zustaendig)).orderBy(fahrzeugmeldung.gemeldetAm, fahrzeugmeldung.position).all()
    .filter((m) => m.status !== "erledigt" && je.has(m.stammId));
  const listen: Aufgabenliste[] = [
    {
      schluessel: "ungeklaert", titel: "Einsatzbereitschaft ungeklärt",
      eintraege: fahrzeuge.filter((f) => f.einsatz.status === "ungeklaert").map((f) => ({ id: f.id, titel: fahrzeugTitel(f), text: f.einsatz.text ?? "", href: `/fahrzeug/${f.id}` })),
    },
    {
      schluessel: "ohne_zustaendig", titel: "Meldungen ohne Zuständigkeit",
      eintraege: meldungen.map((m) => ({ id: m.id, titel: kurzText(m.beschreibung), text: fahrzeugTitel(je.get(m.stammId)!), href: `/meldungen/${m.id}` })),
    },
    {
      schluessel: "fuhrparkcheck", titel: "Fuhrparkchecks fällig",
      eintraege: fahrzeuge.filter((f) => f.aktiv).flatMap((f) => {
        const st = staende.get(f.id);
        return st && (st.stufe === "ueberfaellig" || st.stufe === "bald") ? [{ f, st }] : [];
      }).sort((a, b) => a.st.naechster!.localeCompare(b.st.naechster!))
        .map(({ f, st }) => ({ id: f.id, titel: fahrzeugTitel(f), text: st.text, href: `/fahrzeug/${f.id}` })),
    },
  ];
  return listen.filter((l) => l.eintraege.length > 0);
}
