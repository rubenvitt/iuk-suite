/**
 * Testhilfe: Wahlen in einem bestimmten Zustand, ohne Browser-Krypto. Nur für Tests (wie `testDb.ts`);
 * `_lib` ist ein privater Ordner und erzeugt keine Route. Braucht `AUTH_SECRET` (Codes).
 */
import { and, eq } from "drizzle-orm";
import type { AbstimmenDb } from "../../_db/client";
import { wahlCodes, wahlen, wahlErgebnis } from "../../_db/schema";
import { ladeWahl, wahlRahmen, type WahlDaten } from "./abfragen";
import { zaehle } from "./auszaehlung";
import { legeWahlAn, neueCodes, type WahlEingabe } from "./schreiben";
import type { Stimmzettel } from "./stimmzettel";

export const TEST_EINGABE: WahlEingabe = {
  titel: "Jugendsprecher:in",
  plaetze: 1,
  reihenfolge: "eingabe",
  kandidaten: [{ name: "Ärne Öztürk" }, { name: "Zoë Weiß", zusatz: "Gruppe 2" }, { name: "Ben" }],
};

/** Eine offene Wahl mit `codes` ausgegebenen Codes. */
export async function offeneTestWahl(db: AbstimmenDb, besitzer = "sub-leitung", codes = 5, eingabe = TEST_EINGABE): Promise<WahlDaten> {
  const id = legeWahlAn(db, besitzer, eingabe);
  const schreibe = await neueCodes(id, codes);
  db.transaction((tx) => schreibe(tx));
  db.update(wahlen).set({ status: "offen", oeffentlicherSchluessel: "pk" }).where(eq(wahlen.id, id)).run();
  return ladeWahl(db, id)!;
}

/**
 * Zählt `zettel` (je Zettel ein verbrauchter Code) und schreibt das Ergebnis fest, wie `auszaehlen` es täte.
 * Ohne `zettel`: die erste Person bekommt zwei Stimmen, die zweite eine.
 */
export function zaehleTestWahl(db: AbstimmenDb, w: WahlDaten, zettel?: Stimmzettel[], ungueltig = 0): void {
  const liste: Stimmzettel[] = zettel ?? [
    { art: "auswahl", gewaehlt: [w.kandidaten[0].id] },
    { art: "auswahl", gewaehlt: [w.kandidaten[0].id] },
    { art: "auswahl", gewaehlt: [w.kandidaten[1].id] },
  ];
  const ergebnis = zaehle(liste, wahlRahmen(w), ungueltig);
  const nummern = db.select({ nummer: wahlCodes.nummer }).from(wahlCodes).where(eq(wahlCodes.wahlId, w.id)).all();
  for (const { nummer } of nummern.slice(0, ergebnis.abgegeben)) {
    db.update(wahlCodes).set({ verbraucht: true, lesbar: null }).where(and(eq(wahlCodes.wahlId, w.id), eq(wahlCodes.nummer, nummer))).run();
  }
  db.insert(wahlErgebnis).values({ wahlId: w.id, inhalt: JSON.stringify(ergebnis), ausgezaehltAm: Date.now() }).run();
  db.update(wahlen).set({ status: "ausgezaehlt" }).where(eq(wahlen.id, w.id)).run();
}

export function setzeErgebnisOeffentlich(db: AbstimmenDb, id: string, an: boolean): void {
  db.update(wahlen).set({ ergebnisOeffentlich: an }).where(eq(wahlen.id, id)).run();
}
