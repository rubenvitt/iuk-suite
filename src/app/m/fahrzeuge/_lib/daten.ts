/**
 * Lesen und Pflegen des Bestands. Ein ausgemustertes Fahrzeug wird zuerst deaktiviert; nur ein Fahrzeug
 * außer Dienst lässt sich löschen (`loescheFahrzeug`). Gelöscht heißt: weg aus der Fahrzeugverwaltung, die
 * Zeile bleibt mit `geloeschtAm` — andere Apps verweisen auf die Kennung, versiegelte Einsätze tragen sie.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { FahrzeugeDb, FahrzeugeSchreiber } from "../_db/client";
import { fahrzeugakte, fuhrparkplan, pruefung, reifensatz, stammfahrzeug } from "../_db/schema";
import type { Art, FahrzeugEingabe } from "./eingabe";
import { EINSATZBEREIT, istEinsatzStatus, type EinsatzStand } from "./technik/typen";

export interface FahrzeugDTO {
  id: string;
  art: Art;
  typ: string;
  funkrufname: string;
  funkkenner: string | null;
  kennzeichen: string | null;
  standort: string;
  bemerkung: string | null;
  aktiv: boolean;
  aktualisiertAm: string;
  /** Einsatzbereitschaft (IDA-490), unabhängig von `aktiv`. */
  einsatz: EinsatzStand;
}

export class NichtGefunden extends Error {
  constructor() {
    super("Dieses Fahrzeug gibt es nicht mehr.");
  }
}

/** Gelöscht wird nur, was außer Dienst ist. */
export class NochImDienst extends Error {
  constructor() {
    super("Dieses Fahrzeug ist noch im Dienst. Stell es zuerst außer Dienst.");
  }
}

/** Ein eindeutiges Feld ist schon an ein anderes Fahrzeug vergeben. */
export class SchonVergeben extends Error {
  constructor(readonly feld: "funkkenner" | "kennzeichen") {
    super(feld === "funkkenner" ? "Diesen Funkkenner hat schon ein anderes Fahrzeug." : "Dieses Kennzeichen hat schon ein anderes Fahrzeug.");
  }
}

/** Übersetzt den `UNIQUE constraint failed`-Fehler von better-sqlite3 in `SchonVergeben` — mit dem Feld aus der Meldung. */
function eindeutig<T>(schreiben: () => T): T {
  try {
    return schreiben();
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed: stammfahrzeug\.funkkenner/.test(e.message)) throw new SchonVergeben("funkkenner");
    if (e instanceof Error && /UNIQUE constraint failed: stammfahrzeug\.kennzeichen/.test(e.message)) throw new SchonVergeben("kennzeichen");
    throw e;
  }
}

type Zeile = typeof stammfahrzeug.$inferSelect;
const alsDTO = (z: Zeile): FahrzeugDTO => ({
  id: z.id, art: z.art, typ: z.typ, funkrufname: z.funkrufname, funkkenner: z.funkkenner, kennzeichen: z.kennzeichen,
  standort: z.standort, bemerkung: z.bemerkung, aktiv: z.aktiv, aktualisiertAm: z.aktualisiertAm.toISOString(),
  // Ein Wert, den die Datenbank nicht kennen sollte (von Hand geändert), zählt als einsatzbereit.
  einsatz: istEinsatzStatus(z.einsatzStatus)
    ? { status: z.einsatzStatus, text: z.einsatzText, seit: z.einsatzSeit?.toISOString() ?? null, ...(z.werkstattSeit ? { werkstattSeit: z.werkstattSeit.toISOString() } : {}) }
    : EINSATZBEREIT,
});

/** Bedingung für alles, was die Fahrzeugverwaltung selbst zeigt oder ändert. */
export const nichtGeloescht = isNull(stammfahrzeug.geloeschtAm);

/** Nach Standort, dann Funkkenner (numerisch, „11-83-2“ vor „11-83-10“), dann Funkrufname. */
export function listeFahrzeuge(db: FahrzeugeDb): FahrzeugDTO[] {
  const sortierer = new Intl.Collator("de", { numeric: true });
  return db.select().from(stammfahrzeug).where(nichtGeloescht).orderBy(asc(stammfahrzeug.standort)).all().map(alsDTO).sort((a, b) =>
    sortierer.compare(a.standort, b.standort)
    || sortierer.compare(a.funkkenner ?? "\uffff", b.funkkenner ?? "\uffff")
    || sortierer.compare(a.funkrufname, b.funkrufname));
}

/** Legt an (`id === null`) oder ändert. `aktualisiertAm` rückt nur vor, wenn sich ein Wert ändert. */
export function speichereFahrzeug(db: FahrzeugeSchreiber, id: string | null, e: FahrzeugEingabe, jetzt = new Date()): FahrzeugDTO {
  return eindeutig(() => {
    if (id === null) {
      return alsDTO(db.insert(stammfahrzeug).values({ id: nanoid(), ...e, angelegtAm: jetzt, aktualisiertAm: jetzt }).returning().get());
    }
    const alt = db.select().from(stammfahrzeug).where(and(eq(stammfahrzeug.id, id), nichtGeloescht)).get();
    if (!alt) throw new NichtGefunden();
    const gleich = (Object.keys(e) as (keyof FahrzeugEingabe)[]).every((k) => alt[k] === e[k]);
    if (gleich) return alsDTO(alt);
    return alsDTO(db.update(stammfahrzeug).set({ ...e, aktualisiertAm: jetzt }).where(eq(stammfahrzeug.id, id)).returning().get());
  });
}

export function setzeAktiv(db: FahrzeugeDb, id: string, aktiv: boolean, jetzt = new Date()): void {
  const z = db.update(stammfahrzeug).set({ aktiv, aktualisiertAm: jetzt }).where(and(eq(stammfahrzeug.id, id), nichtGeloescht)).returning({ id: stammfahrzeug.id }).get();
  if (!z) throw new NichtGefunden();
}

/**
 * Löscht ein Fahrzeug außer Dienst: Akte, Fuhrparkplan, Prüfungen und Reifensätze sind weg, die Stammzeile bekommt
 * `geloeschtAm`. Andere Apps sehen es über die Bereitstellung weiter als außer Dienst und stellen ihre
 * eigene Zeile beim nächsten Abgleich still; die Zuordnungen des Erstimports bleiben, damit er es nicht
 * wieder vorschlägt. Funkkenner und Kennzeichen sind danach wieder frei.
 */
export function loescheFahrzeug(db: FahrzeugeDb, id: string, jetzt = new Date()): void {
  db.transaction((tx) => {
    const f = tx.select({ aktiv: stammfahrzeug.aktiv }).from(stammfahrzeug).where(and(eq(stammfahrzeug.id, id), nichtGeloescht)).get();
    if (!f) throw new NichtGefunden();
    if (f.aktiv) throw new NochImDienst();
    tx.delete(pruefung).where(eq(pruefung.stammId, id)).run();
    tx.delete(reifensatz).where(eq(reifensatz.stammId, id)).run();
    tx.delete(fuhrparkplan).where(eq(fuhrparkplan.stammId, id)).run();
    tx.delete(fahrzeugakte).where(eq(fahrzeugakte.stammId, id)).run();
    tx.update(stammfahrzeug).set({ geloeschtAm: jetzt, aktualisiertAm: jetzt }).where(eq(stammfahrzeug.id, id)).run();
  });
}
