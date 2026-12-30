/**
 * Migriert `wiki.db` und legt an, was `e2e/wiki-oeffentlich.spec.ts`, `e2e/wiki-api.spec.ts` und `e2e/wiki.spec.ts` brauchen (feste
 * Kennungen, fester Freigabelink, feste Schlüssel aus `e2e/helpers/wiki.ts`): gerufen EINMAL aus `webServer.command`
 * in `playwright.config.ts`, VOR `next dev` (Bauform wie `e2e/seed-fahrzeuge.ts`). Idempotent.
 *
 * Bewusst NICHT `pnpm seed:lokal wiki`: dessen Freigabelink ist zufällig, und der Bereich hat keine Schlüssel.
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { moduleDbPath, openModuleDatabase } from "@/core/db";
import { getDb } from "@/app/m/wiki/_db/client";
import { apiSchluessel, bereiche, gruppen, gruppenMitglieder, personen, revisionen, seiten } from "@/app/m/wiki/_db/schema";
import { freigabeHash } from "@/app/m/wiki/_lib/freigabe";
import { schluesselHash } from "@/app/m/wiki/_lib/schluessel";
import {
  WIKI_E2E_BEREICH, WIKI_E2E_GRUPPE, WIKI_E2E_INTERN, WIKI_E2E_MITGLIED, WIKI_E2E_PERSON, WIKI_E2E_SCHLUESSEL, WIKI_E2E_SEITEN, WIKI_E2E_TOKEN,
} from "./helpers/wiki";

function migriere(): void {
  const sqlite = openModuleDatabase(moduleDbPath("wiki"));
  migrate(drizzle(sqlite), { migrationsFolder: "src/app/m/wiki/_db/migrations" });
  sqlite.close();
}

const START = `Die Kanäle gelten für Übungen im Kreisgebiet.

## Gruppen

| Zweck | Rufgruppe |
| --- | --- |
| Führung | TMO 1 |
| Übung | TMO Übung |

> [!hinweis] Vor jedem Dienst die Akkus prüfen.`;

function seede(): void {
  const db = getDb();
  const jetzt = Date.now();
  // Gruppe und Personen (WIKI-3) vor dem Abbruch unten: eine ältere e2e-Datenbank hat die Bereiche schon.
  db.insert(gruppen).values({ ...WIKI_E2E_GRUPPE, sortierung: 0, angelegtAm: jetzt, geaendertAm: jetzt }).onConflictDoNothing().run();
  db.insert(personen).values([WIKI_E2E_MITGLIED, WIKI_E2E_PERSON]).onConflictDoNothing().run();
  db.insert(gruppenMitglieder).values({ gruppeId: WIKI_E2E_GRUPPE.id, ...WIKI_E2E_MITGLIED, angelegtAm: jetzt }).onConflictDoNothing().run();
  if (db.select({ id: bereiche.id }).from(bereiche).where(eq(bereiche.id, WIKI_E2E_BEREICH.id)).get()) return;
  db.transaction((tx) => {
    tx.insert(bereiche).values({
      ...WIKI_E2E_BEREICH, sortierung: 90, lesenAlle: true, lesen: [], schreiben: [WIKI_E2E_GRUPPE.id], freigabeAn: true, freigabeToken: WIKI_E2E_TOKEN,
      freigabeHash: freigabeHash(WIKI_E2E_TOKEN), freigabeGueltigTage: null, freigabeAblaufAm: null, angelegtAm: jetzt, geaendertAm: jetzt,
    }).run();
    tx.insert(bereiche).values({ ...WIKI_E2E_INTERN, sortierung: 91, lesen: [WIKI_E2E_GRUPPE.id], schreiben: [WIKI_E2E_GRUPPE.id], angelegtAm: jetzt, geaendertAm: jetzt }).run();
    const seite = (s: { id: string; titel: string; slug: string }, bereichId: string, inhalt: string, elternId: string | null, sortierung: number) => {
      tx.insert(seiten).values({
        id: s.id, bereichId, elternId, titel: s.titel, slug: s.slug, inhalt, sortierung, revision: 1, angelegtAm: jetzt, geaendertAm: jetzt,
        geaendertVonSub: "e2e-seed", geaendertVonName: "Seed-Rolle",
      }).run();
      tx.insert(revisionen).values({ id: `${s.id.slice(0, 24)}000000000001`, seiteId: s.id, nr: 1, titel: s.titel, inhalt, am: jetzt, vonSub: "e2e-seed", vonName: "Seed-Rolle" }).run();
    };
    seite(WIKI_E2E_SEITEN.start, WIKI_E2E_BEREICH.id, START, null, 0);
    seite(WIKI_E2E_SEITEN.unter, WIKI_E2E_BEREICH.id, "Nach jedem Dienst laden.", WIKI_E2E_SEITEN.start.id, 0);
    // Slug aus der Zeit, als `dateien` noch nicht gesperrt war: die Leseansicht zeigt die Seite trotzdem.
    seite(WIKI_E2E_SEITEN.dateien, WIKI_E2E_BEREICH.id, `Siehe [[${WIKI_E2E_SEITEN.unter.titel}|Laden]] und [Start](/b/${WIKI_E2E_BEREICH.slug}/${WIKI_E2E_SEITEN.start.slug}), nicht [intern](/b/${WIKI_E2E_INTERN.slug}/${WIKI_E2E_SEITEN.intern.slug}).`, null, 1);
    seite(WIKI_E2E_SEITEN.intern, WIKI_E2E_INTERN.id, "Steht nicht im Link.", null, 0);
    for (const [recht, klartext] of Object.entries(WIKI_E2E_SCHLUESSEL) as ["lesen" | "schreiben", string][]) {
      tx.insert(apiSchluessel).values({
        id: recht === "lesen" ? "d4e5f6a7-b8c9-4012-8def-012345678901" : "e5f6a7b8-c9d0-4123-9ef0-123456789012",
        name: `e2e ${recht}`, hash: schluesselHash(klartext), anfang: klartext.slice(0, 7), recht, bereichIds: [WIKI_E2E_BEREICH.id], angelegtAm: jetzt,
      }).run();
    }
  });
}

// Kein Top-Level-`await`: `tsx` übersetzt dieses Skript nach CJS.
migriere();
seede();
console.log(`[e2e] wiki migriert + Freigabe, Schlüssel und Gruppe sichergestellt: ${moduleDbPath("wiki")}`);
