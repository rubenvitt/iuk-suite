import { eq } from "drizzle-orm";
import { randomId } from "@/core/zufallsId";
import type { AbstimmenDb } from "../_db/client";
import { umfrageAntworten, umfragen, wahlCodes, wahlen, wahlErgebnis, wahlStimmzettel } from "../_db/schema";
import { pruefeAntworten, SONSTIGES } from "./umfrage/antworten";
import type { Frage } from "./umfrage/fragen";
import { antwortZeile, legeUmfrageAn } from "./umfrage/schreiben";
import { ladeWahl, wahlRahmen } from "./wahl/abfragen";
import { zaehle } from "./wahl/auszaehlung";
import { legeWahlAn, neueCodes } from "./wahl/schreiben";
import type { Stimmzettel } from "./wahl/stimmzettel";
import { erzeugeAuszaehlschluessel } from "./wahl/urne/krypto";

export const DEMO_OFFEN = "Wahl der Jugendsprecher:in (Demo)";
export const DEMO_AUSGEZAEHLT = "Wahl der Gruppenleitung (Demo)";
export const DEMO_UMFRAGE = "Rückblick auf das Sommerfest (Demo)";
const DEMO_BESITZER = "lokal-demo";

/**
 * Lokale Demodaten — bewusst NICHT am Boot. Idempotent je Wahl (am Titel erkannt), additiv.
 *
 * - eine offene Wahl mit drei Kandidierenden und zehn Codes; den privaten Auszählschlüssel gibt es nur in
 *   diesem Protokoll (lokal, Demo) — so lässt sie sich nach dem Schließen auch auszählen;
 * - eine ausgezählte Wahl über eine Person (Ja/Nein/Enthaltung) mit Ergebnis;
 * - eine offene Umfrage mit jeder Frageart und zwölf Antworten.
 *
 * Codes brauchen das Server-Geheimnis (`AUTH_SECRET`); fehlt es, bleiben die Wahlen, wie sie sind.
 */
export async function seedLokalAbstimmen(db: AbstimmenDb, jetzt = Date.now()): Promise<string[]> {
  const protokoll: string[] = [seedDemoUmfrage(db, jetzt)];
  if (!process.env.AUTH_SECRET?.trim()) return [...protokoll, "abstimmen: AUTH_SECRET fehlt, keine Demo-Wahlen angelegt"];
  const da = (titel: string) => !!db.select({ id: wahlen.id }).from(wahlen).where(eq(wahlen.titel, titel)).get();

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

const DEMO_FRAGEN: Frage[] = [
  { id: "abschnitt", art: "abschnitt", titel: "Das Fest", pflicht: false },
  {
    id: "gesamt", art: "einfach", titel: "Wie hat dir das Sommerfest gefallen?", pflicht: true, sonstiges: true,
    optionen: [{ id: "sehr-gut", text: "Sehr gut" }, { id: "gut", text: "Gut" }, { id: "geht-so", text: "Geht so" }],
  },
  {
    id: "highlights", art: "mehrfach", titel: "Was war dein Highlight?", hilfe: "Wähle bis zu zwei.", pflicht: false, max: 2,
    optionen: [{ id: "grill", text: "Grillen" }, { id: "spiele", text: "Spiele" }, { id: "musik", text: "Musik" }, { id: "fuehrung", text: "Wachenführung" }],
  },
  {
    id: "anreise", art: "liste", titel: "Wie bist du angereist?", pflicht: false,
    optionen: [{ id: "auto", text: "Auto" }, { id: "rad", text: "Fahrrad" }, { id: "oepnv", text: "Bus und Bahn" }, { id: "fuss", text: "Zu Fuß" }],
  },
  { id: "wieder", art: "janein", titel: "Kommst du nächstes Jahr wieder?", pflicht: true },
  { id: "essen", art: "skala", titel: "Wie fandest du das Essen?", pflicht: false, skala: { bis: 5, links: "gar nicht", rechts: "sehr" } },
  { id: "wunsch", art: "kurztext", titel: "Ein Wunsch fürs nächste Mal?", pflicht: false },
  { id: "sonst", art: "langtext", titel: "Was möchtest du uns sonst noch sagen?", pflicht: false },
  { id: "personen", art: "zahl", titel: "Mit wie vielen Personen warst du da?", pflicht: false, min: 1, max: 20 },
  { id: "termin", art: "datum", titel: "Welcher Termin passt dir nächstes Jahr?", pflicht: false },
];

const DEMO_ANTWORTEN: Record<string, unknown>[] = [
  { gesamt: "sehr-gut", highlights: ["grill", "musik"], anreise: "rad", wieder: true, essen: 5, wunsch: "Mehr vegetarisch", personen: 2, termin: "2027-07-10" },
  { gesamt: "gut", highlights: ["spiele"], anreise: "auto", wieder: true, essen: 4, personen: 4 },
  { gesamt: "sehr-gut", highlights: ["fuehrung"], anreise: "fuss", wieder: true, essen: 4, sonst: "Tolle Stimmung, danke an alle Helfenden!" },
  { gesamt: "geht-so", anreise: "auto", wieder: false, essen: 2, wunsch: "Früher anfangen", personen: 1 },
  { gesamt: { option: SONSTIGES, sonstiges: "War nur kurz da" }, wieder: true, essen: 3 },
  { gesamt: "gut", highlights: ["grill", "spiele"], anreise: "oepnv", wieder: true, essen: 4, termin: "2027-07-17" },
  { gesamt: "sehr-gut", highlights: ["musik"], anreise: "rad", wieder: true, essen: 5, personen: 3, termin: "2027-07-10" },
  { gesamt: "gut", anreise: "auto", wieder: true, wunsch: "Mehr Schatten", personen: 5 },
  { gesamt: "sehr-gut", highlights: ["grill"], wieder: true, essen: 5, sonst: "Gerne wieder mit Kinderprogramm." },
  { gesamt: "gut", highlights: ["spiele", "fuehrung"], anreise: "fuss", wieder: true, essen: 3, termin: "2027-07-03" },
  { gesamt: "geht-so", anreise: "auto", wieder: false, essen: 3, wunsch: "Bessere Ausschilderung" },
  { gesamt: "sehr-gut", highlights: ["musik", "grill"], anreise: "oepnv", wieder: true, essen: 4, personen: 2, termin: "2027-07-10" },
];

/** Eine offene Demo-Umfrage mit jeder Frageart und zwölf Antworten (verteilt über die letzten Tage). */
function seedDemoUmfrage(db: AbstimmenDb, jetzt: number): string {
  if (db.select({ id: umfragen.id }).from(umfragen).where(eq(umfragen.titel, DEMO_UMFRAGE)).get()) {
    return `abstimmen: „${DEMO_UMFRAGE}" vorhanden, nichts geändert`;
  }
  const id = legeUmfrageAn(db, DEMO_BESITZER, {
    titel: DEMO_UMFRAGE,
    einleitung: "Wir möchten wissen, wie dir das Fest gefallen hat. Die Umfrage ist anonym.",
    abschluss: "Danke fürs Mitmachen!",
    fragen: DEMO_FRAGEN,
  }, jetzt);
  const zeilen = DEMO_ANTWORTEN.map((roh, i) => {
    const r = pruefeAntworten(DEMO_FRAGEN, roh);
    if (!r.ok) throw new Error(`Demo-Antwort ${i} ist ungültig: ${JSON.stringify(r.fehler)}`);
    return antwortZeile(id, r.antworten, jetzt - (i % 4) * 86_400_000);
  });
  db.transaction((tx) => {
    tx.update(umfragen).set({ status: "offen" }).where(eq(umfragen.id, id)).run();
    tx.insert(umfrageAntworten).values(zeilen).run();
  });
  return `abstimmen: „${DEMO_UMFRAGE}" offen, ${zeilen.length} Antworten`;
}
