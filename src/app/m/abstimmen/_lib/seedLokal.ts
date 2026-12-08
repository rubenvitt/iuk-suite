import { eq } from "drizzle-orm";
import { randomId } from "@/core/zufallsId";
import type { AbstimmenDb } from "../_db/client";
import { wahlCodes, wahlen, wahlErgebnis, wahlStimmzettel } from "../_db/schema";
import { ladeWahl, wahlRahmen } from "./wahl/abfragen";
import { zaehle } from "./wahl/auszaehlung";
import { legeWahlAn, neueCodes } from "./wahl/schreiben";
import type { Stimmzettel } from "./wahl/stimmzettel";
import { erzeugeAuszaehlschluessel } from "./wahl/urne/krypto";

export const DEMO_OFFEN = "Wahl der Jugendsprecher:in (Demo)";
export const DEMO_AUSGEZAEHLT = "Wahl der Gruppenleitung (Demo)";
const DEMO_BESITZER = "lokal-demo";

/**
 * Lokale Demodaten — bewusst NICHT am Boot. Idempotent je Wahl (am Titel erkannt), additiv.
 *
 * - eine offene Wahl mit drei Kandidierenden und zehn Codes; den privaten Auszählschlüssel gibt es nur in
 *   diesem Protokoll (lokal, Demo) — so lässt sie sich nach dem Schließen auch auszählen;
 * - eine ausgezählte Wahl über eine Person (Ja/Nein/Enthaltung) mit Ergebnis.
 *
 * Codes brauchen das Server-Geheimnis (`AUTH_SECRET`); fehlt es, bleibt alles, wie es ist.
 */
export async function seedLokalAbstimmen(db: AbstimmenDb, jetzt = Date.now()): Promise<string[]> {
  if (!process.env.AUTH_SECRET?.trim()) return ["abstimmen: AUTH_SECRET fehlt, keine Demo-Wahlen angelegt"];
  const da = (titel: string) => !!db.select({ id: wahlen.id }).from(wahlen).where(eq(wahlen.titel, titel)).get();
  const protokoll: string[] = [];

  if (da(DEMO_OFFEN)) {
    protokoll.push(`abstimmen: „${DEMO_OFFEN}" vorhanden, nichts geändert`);
  } else {
    const id = legeWahlAn(db, DEMO_BESITZER, {
      titel: DEMO_OFFEN,
      beschreibung: "Zwei Plätze sind zu vergeben.",
      plaetze: 2,
      reihenfolge: "alphabetisch",
      kandidaten: [{ name: "Anna Beispiel" }, { name: "Ben Muster", zusatz: "Gruppe Nord" }, { name: "Cem Probe" }],
    }, jetzt);
    const schluessel = await erzeugeAuszaehlschluessel();
    const schreibeCodes = await neueCodes(id, 10);
    db.transaction((tx) => {
      tx.update(wahlen).set({ status: "offen", oeffentlicherSchluessel: schluessel.oeffentlich }).where(eq(wahlen.id, id)).run();
      schreibeCodes(tx);
    });
    protokoll.push(`abstimmen: „${DEMO_OFFEN}" offen, 10 Codes; Auszählschlüssel (nur lokal): ${schluessel.privat}`);
  }

  if (da(DEMO_AUSGEZAEHLT)) {
    protokoll.push(`abstimmen: „${DEMO_AUSGEZAEHLT}" vorhanden, nichts geändert`);
  } else {
    const id = legeWahlAn(db, DEMO_BESITZER, {
      titel: DEMO_AUSGEZAEHLT,
      plaetze: 1,
      reihenfolge: "eingabe",
      kandidaten: [{ name: "Dana Vorbild" }],
    }, jetzt);
    const w = ladeWahl(db, id, jetzt)!;
    const k = w.kandidaten[0].id;
    const zettel: Stimmzettel[] = (["ja", "ja", "ja", "nein", "enthaltung"] as const).map((v) => ({ art: "einzeln", je: { [k]: v } }));
    const ergebnis = zaehle(zettel, wahlRahmen(w));
    const schreibeCodes = await neueCodes(id, zettel.length);
    const schluessel = await erzeugeAuszaehlschluessel();
    db.transaction((tx) => {
      schreibeCodes(tx);
      tx.update(wahlCodes).set({ verbraucht: true, lesbar: null }).where(eq(wahlCodes.wahlId, id)).run();
      tx.insert(wahlStimmzettel).values(zettel.map((z) => ({ id: randomId(), wahlId: id, inhalt: JSON.stringify(z) }))).run();
      tx.insert(wahlErgebnis).values({ wahlId: id, inhalt: JSON.stringify(ergebnis), ausgezaehltAm: jetzt }).run();
      tx.update(wahlen).set({ status: "ausgezaehlt", oeffentlicherSchluessel: schluessel.oeffentlich }).where(eq(wahlen.id, id)).run();
    });
    protokoll.push(`abstimmen: „${DEMO_AUSGEZAEHLT}" ausgezählt (5 Stimmen)`);
  }
  return protokoll;
}
