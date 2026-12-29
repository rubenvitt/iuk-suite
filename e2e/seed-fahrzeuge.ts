/**
 * Migriert `fahrzeuge.db` und legt EIN Fahrzeug mit vollem Terminbild an: gerufen EINMAL aus
 * `webServer.command` in `playwright.config.ts`, VOR `next dev` (Bauform wie `e2e/seed-einsatzbuch.ts`).
 *
 * Wofür (IDA-474): `e2e/tabellen-desktop.spec.ts` misst Fahrzeugtafel und Akte bei 1280px. Ohne Termine
 * stünde dort nur „nicht erfasst“; dieses Fahrzeug trägt den längsten Text je Spalte: HU, UVV und Weitere
 * überfällig (bis über 1000 Tage), Service 20.000 km über der Kilometergrenze, falscher Reifensatz.
 *
 * Bewusst NICHT `pnpm seed:lokal fahrzeuge`: dessen Funkkenner gleichen denen der anderen Module, und der
 * Erstimport (`e2e/fahrzeuge.spec.ts`) erwartet, dass die Quellen noch „neue Fahrzeuge“ vorschlagen.
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase, moduleDbPath } from "@/core/db";
import { getDb } from "@/app/m/fahrzeuge/_db/client";
import { fahrzeugakte, fahrzeugmeldung, fuhrparkplan, hallenplan, meldungsverknuepfung, meldungsverlauf, pruefung, reifensatz, stammfahrzeug, technikcheck } from "@/app/m/fahrzeuge/_db/schema";
import { punkteFuer } from "@/app/m/fahrzeuge/_lib/technik/katalog";
import { heute } from "@/app/m/fahrzeuge/_lib/akte/heute";
import { saisonPflicht } from "@/app/m/fahrzeuge/_lib/akte/regeln";
import { E2E_CHECK_ID, E2E_MELDUNG_ID, E2E_TAFEL_FAHRZEUG_ID, E2E_TECHNIK_FAHRZEUG_ID } from "./helpers/fahrzeuge";

function migriere(): void {
  const sqlite = openModuleDatabase(moduleDbPath("fahrzeuge"));
  migrate(drizzle(sqlite), { migrationsFolder: "src/app/m/fahrzeuge/_db/migrations" });
  sqlite.close();
}

/** Kalendertag `tage` Tage vor `tag`, in UTC gerechnet (wie `seedLokal.ts`). */
function tageVor(tag: string, tage: number): string {
  const [j, m, t] = tag.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1, t - tage)).toISOString().slice(0, 10);
}

function seede(): void {
  const db = getDb();
  const id = E2E_TAFEL_FAHRZEUG_ID;
  const tag = heute();
  const jetzt = new Date();
  // Idempotent: steht das Fahrzeug schon, bleibt alles, wie es ist.
  if (db.select({ id: stammfahrzeug.id }).from(stammfahrzeug).where(eq(stammfahrzeug.id, id)).get()) return;
  const falsch = saisonPflicht(tag) === "Winter" ? "Sommer" : "Winter";
  db.transaction((tx) => {
    tx.insert(stammfahrzeug).values({
      id, art: "fahrzeug", typ: "GW-San", funkrufname: "Rotkreuz E2E Langtext 99-64-1", funkkenner: "99-64-1",
      kennzeichen: "UE-DRK-9964", standort: "Bad Bevensen", bemerkung: "", aktiv: true, angelegtAm: jetzt, aktualisiertAm: jetzt,
    }).run();
    tx.insert(fahrzeugakte).values({ stammId: id, km: 152_340, kmAm: tageVor(tag, 3), reifenAufgezogen: falsch, laengeCm: 740, breiteCm: 245, hoeheCm: 330 }).run();
    tx.insert(reifensatz).values({ id: `${id}-r1`, stammId: id, art: falsch, dot: "0115", lager: "" }).run();
    const p = (n: number, art: "HU" | "UVV" | "Service" | "Weitere", name: string, vorTagen: number, km?: { zuletztKm: number; kmAbstand: number }) =>
      tx.insert(pruefung).values({
        id: `${id}-p${n}`, stammId: id, art, name, monate: 12, zuletzt: tageVor(tag, 365 + vorTagen),
        kmAbstand: km?.kmAbstand ?? null, zuletztKm: km?.zuletztKm ?? null, angelegtAm: jetzt,
      }).run();
    // Beide Formen des Ampeltexts: bis 90 Tage „seit 88 Tagen“ (die längste), darüber der Monat („seit 08/2023“).
    p(1, "HU", "HU (TÜV)", 1234);
    p(2, "UVV", "UVV-Prüfung", 88);
    // Termin erst in 200 Tagen, Kilometer 20.000 drüber: „20.000 km drüber“ ist der längste Text der Service-Spalte.
    p(3, "Service", "Inspektion", -200, { zuletztKm: 102_340, kmAbstand: 30_000 });
    p(4, "Weitere", "Stromerzeuger (DGUV V3)", 412);
  });
}

/**
 * IDA-490: eine offene Meldung mit langem Text und ein Check mit allen Prüfpunkten am Tafelfahrzeug — für die
 * Breitenmessung der Listen, der Detailseiten und der Stichpunkte in Tafel und Akte. Direkt in die Tabellen,
 * ohne Statuswechsel (das Fahrzeug bleibt einsatzbereit, andere Specs zählen auf seine Termine). Idempotent.
 */
function seedeTechnik(): void {
  const db = getDb();
  const id = E2E_TAFEL_FAHRZEUG_ID;
  if (db.select({ id: technikcheck.id }).from(technikcheck).where(eq(technikcheck.id, E2E_CHECK_ID)).get()) return;
  const jetzt = new Date();
  const vorlage = punkteFuer({ fahrzeug: { art: "fahrzeug" }, technik: { motorArt: "diesel-hybrid", besonderheiten: ["Sondersignal", "AdBlue", "Rückfahrkamera", "Ladebordwand", "Rampe", "Elektrische Trittstufe", "Anhängerkupplung", "Landstrom"] } });
  const ergebnisse = vorlage.flatMap((k) => k.punkte.map((p) =>
    p.schluessel === "betriebsbremse" ? { punkt: p.schluessel, ergebnis: "mangel", meldungen: [E2E_MELDUNG_ID] }
      : p.schluessel === "hupe" ? { punkt: p.schluessel, ergebnis: "nicht_geprueft", begruendung: "Nachtruhe auf dem Gelände der Wache, Hupe beim nächsten Check prüfen" }
        : p.stufe ? { punkt: p.schluessel, ergebnis: "ok", stufe: "dreiviertel" } : { punkt: p.schluessel, ergebnis: "ok" }));
  db.transaction((tx) => {
    tx.insert(technikcheck).values({
      id: E2E_CHECK_ID, stammId: id, art: "technisch", name: "Maximiliane Beispiel-Langername", km: 152_340, kmVorher: 152_340, kmHinweis: "gleich",
      vorlage, ergebnisse, bemerkung: "Fahrzeug nach dem Check gewaschen und mit vollem Tank in die Halle gestellt.", abgeschlossenAm: jetzt,
      vorgangId: "e2e-check-vorgang", quelleTyp: "oidc", quelleId: null,
    }).run();
    tx.insert(fahrzeugmeldung).values({
      id: E2E_MELDUNG_ID, stammId: id, vorgangId: "e2e-check-vorgang", position: 0, herkunft: "technikcheck", kategorie: "bremsen", punkt: "betriebsbremse",
      punktTitel: "Betriebsbremse", beschreibung: "Bremse zieht beim Anbremsen aus höherer Geschwindigkeit deutlich nach links, Bremsscheibe vorn links mit Riefen\nBitte vor dem nächsten Einsatz prüfen lassen.",
      schadensstelle: "vorn links", einschaetzung: "einsatzbereit", status: "in_bearbeitung", zustaendig: "Fuhrparkleitung Bad Bevensen",
      name: "Maximiliane Beispiel-Langername", gemeldetAm: jetzt, fotos: 0,
    }).run();
    tx.insert(meldungsverknuepfung).values({ meldungId: E2E_MELDUNG_ID, checkId: E2E_CHECK_ID, art: "neu" }).run();
    tx.insert(meldungsverlauf).values({ id: "e2e-verlauf-1", meldungId: E2E_MELDUNG_ID, am: jetzt, name: "Maximiliane Beispiel-Langername", was: "Gemeldet" }).run();
  });
}

/** IDA-490: das Fahrzeug für `e2e/fahrzeuge-technik.spec.ts` — einsatzbereit, mit Kilometerstand in der Akte. */
function seedeTechnikFahrzeug(): void {
  const db = getDb();
  const id = E2E_TECHNIK_FAHRZEUG_ID;
  if (db.select({ id: stammfahrzeug.id }).from(stammfahrzeug).where(eq(stammfahrzeug.id, id)).get()) return;
  const jetzt = new Date();
  db.transaction((tx) => {
    tx.insert(stammfahrzeug).values({
      id, art: "fahrzeug", typ: "KTW", funkrufname: "Rotkreuz E2E Technik 99-65-1", funkkenner: "99-65-1",
      kennzeichen: "UE-DRK-9965", standort: "Bad Bevensen", bemerkung: "", aktiv: true, angelegtAm: jetzt, aktualisiertAm: jetzt,
    }).run();
    tx.insert(fahrzeugakte).values({ stammId: id, km: 50_000, kmAm: tageVor(heute(), 10), laengeCm: 695, breiteCm: 230, hoeheCm: 285 }).run();
  });
}

/** IDA-490, Etappe 4: überfällige Fuhrparkchecks — am Tafelfahrzeug mit langen Texten, am Technikfahrzeug mit einer eigenen Kategorie. */
function seedeFuhrpark(): void {
  const punkt = (schluessel: string, titel: string) => ({ schluessel, titel, aktiv: true });
  getDb().insert(fuhrparkplan).values([
    { stammId: E2E_TAFEL_FAHRZEUG_ID, termin: tageVor(heute(), 400), zusatz: [{ ...punkt("x_e2e_lang", "Hydraulische Ladebordwand mit Funkfernbedienung"), punkte: [punkt("x_e2e_lang_1", "Verriegelung und Abrollsicherung der Plattform beidseitig")] }] },
    { stammId: E2E_TECHNIK_FAHRZEUG_ID, termin: tageVor(heute(), 12), zusatz: [{ ...punkt("x_e2e_kran", "Ladekran"), punkte: [punkt("x_e2e_haken", "Kranhaken")] }] },
  ]).onConflictDoNothing().run();
}

/** IDA-492: ein Grundriss mit langen Namen; das Tafelfahrzeug ist zu lang für seinen Platz. Weitere Plätze legt die Spec selbst an. */
function seedeHallenplan(): void {
  const teil = { hoehe: null, fahrzeugId: null };
  getDb().insert(hallenplan).values({
    id: "e2e-halle-1", standort: "Bad Bevensen", name: "Halle 1", breite: 2700, laenge: 1800, stand: 1, geaendertAm: new Date(),
    teile: [
      { ...teil, id: "h1", art: "halle", name: "Fahrzeughalle Katastrophenschutz", x: 100, y: 100, breite: 1800, laenge: 900 },
      { ...teil, id: "t1", art: "tor", name: "Tor 1", x: 200, y: 950, breite: 400, laenge: 50 },
      { ...teil, id: "p1", art: "platz", name: "Stellplatz Sanitätszug", x: 200, y: 200, breite: 400, laenge: 700, hoehe: 350, fahrzeugId: E2E_TAFEL_FAHRZEUG_ID },
    ],
  }).onConflictDoNothing().run();
}

// Kein Top-Level-`await`: `tsx` übersetzt dieses Skript nach CJS.
migriere();
seede();
seedeTechnik();
seedeTechnikFahrzeug();
seedeFuhrpark();
seedeHallenplan();
console.log(`[e2e] fahrzeuge migriert + Tafelfahrzeug sichergestellt: ${moduleDbPath("fahrzeuge")}`);
