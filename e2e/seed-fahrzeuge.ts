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
import { fahrzeugakte, pruefung, reifensatz, stammfahrzeug } from "@/app/m/fahrzeuge/_db/schema";
import { heute } from "@/app/m/fahrzeuge/_lib/akte/heute";
import { saisonPflicht } from "@/app/m/fahrzeuge/_lib/akte/regeln";
import { E2E_TAFEL_FAHRZEUG_ID } from "./helpers/fahrzeuge";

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
    tx.insert(fahrzeugakte).values({ stammId: id, km: 152_340, kmAm: tageVor(tag, 3), reifenAufgezogen: falsch }).run();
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

// Kein Top-Level-`await`: `tsx` übersetzt dieses Skript nach CJS.
migriere();
seede();
console.log(`[e2e] fahrzeuge migriert + Tafelfahrzeug sichergestellt: ${moduleDbPath("fahrzeuge")}`);
