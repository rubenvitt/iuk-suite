import { registerAuditFunctions } from "@/core/audit/context";
import { afterEach, describe, it, expect, beforeEach } from "vitest";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import { mkdirSync, rmSync } from "node:fs";
import * as schema from "@/app/m/portal/_db/schema";

const TEST_DATA_DIR = "./.data/portal-einstellungen-test";

// getDb() geht über core/db/getModuleDb(), und das cacht die Verbindung
// PROZESSWEIT auf globalThis.__suiteDb["portal"] (core/db/index.ts:27-36).
// Vitest teilt sich einen JS-Realm über alle it() dieser Datei — ein bloßes
// rmSync trifft nur die Datei, nicht diesen Cache: die im ersten Test
// geöffnete Verbindung hält ihr Handle auf den inzwischen entfernten Inode
// und liefe an der frisch migrierten Datei komplett vorbei weiter, ohne dass
// je ein Fehler auftaucht (Fix-Runde 1, Befund aus der Durchsicht). Deshalb
// zwei zusätzliche Schritte gegenüber einem bloßen "Verzeichnis neu
// anlegen": die eigene, nur fürs Migrieren geöffnete Verbindung explizit
// schließen, und den globalen Cache verwerfen, damit der nächste
// getDb()-Aufruf im Testcode wirklich neu öffnet. Muster übernommen aus
// files/_lib/boot.test.ts ("frischeDatenbank"), das denselben Cache aus
// demselben Grund zurücksetzt.
beforeEach(() => {
  rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  process.env.DATA_DIR = TEST_DATA_DIR;
  mkdirSync(TEST_DATA_DIR, { recursive: true });
  const sqlite = new Database(`${TEST_DATA_DIR}/portal.db`);
  registerAuditFunctions(sqlite);
  migrate(drizzle(sqlite, { schema }), { migrationsFolder: "./src/app/m/portal/_db/migrations" });
  sqlite.close();
  delete (globalThis as { __suiteDb?: unknown }).__suiteDb;
});

it("liest null, solange nichts gesetzt ist", async () => {
  const { leseAnsprechpartner } = await import("@/app/m/portal/_lib/einstellungen");
  expect(await leseAnsprechpartner()).toBeNull();
});

it("liest den zuletzt gesetzten Wert", async () => {
  const { leseAnsprechpartner, setzeAnsprechpartner } = await import(
    "@/app/m/portal/_lib/einstellungen"
  );
  await setzeAnsprechpartner("IuK-Gruppe — iuk@kreisverband.example");
  expect(await leseAnsprechpartner()).toBe("IuK-Gruppe — iuk@kreisverband.example");
});

it("ein zweites Setzen überschreibt den ersten Wert (onConflictDoUpdate)", async () => {
  const { leseAnsprechpartner, setzeAnsprechpartner } = await import(
    "@/app/m/portal/_lib/einstellungen"
  );
  await setzeAnsprechpartner("erster Wert");
  await setzeAnsprechpartner("zweiter Wert");
  expect(await leseAnsprechpartner()).toBe("zweiter Wert");
});

// Der Leerzustand aus Task 6 unterscheidet "kein Ansprechpartner gepflegt" von
// "Ansprechpartner gepflegt" über genau diesen Rückgabewert — ein nur aus
// Leerraum bestehender Wert muss wie ein fehlender behandelt werden, sonst
// zeigt der Leerzustand fälschlich einen (leeren) Kontaktweg an.
it("behandelt einen nur aus Leerraum bestehenden Wert wie einen fehlenden", async () => {
  const { leseAnsprechpartner, setzeAnsprechpartner } = await import(
    "@/app/m/portal/_lib/einstellungen"
  );
  await setzeAnsprechpartner("   ");
  expect(await leseAnsprechpartner()).toBeNull();
});

// Isolationsbeweis (Fix-Runde 1): dieser Test setzt bewusst einen Wert, den
// KEIN nachfolgender Test mehr sehen darf. Ohne den Rücksetzweg im
// `beforeEach` oben würde er es doch — siehe Kommentar dort.
it("Isolationskanarienvogel: setzt einen Wert für den nächsten Test", async () => {
  const { setzeAnsprechpartner } = await import("@/app/m/portal/_lib/einstellungen");
  await setzeAnsprechpartner("darf im nächsten Test nicht mehr auftauchen");
});

it("liest wieder null, obwohl der vorige Test gerade einen Wert gesetzt hat", async () => {
  const { leseAnsprechpartner } = await import("@/app/m/portal/_lib/einstellungen");
  expect(await leseAnsprechpartner()).toBeNull();
});

describe("Zeitzone (DRK-469)", () => {
  afterEach(async () => {
    const { setzeAktiveZeitzone, STANDARD_ZEITZONE } = await import("@/core/zeit");
    setzeAktiveZeitzone(STANDARD_ZEITZONE);
  });

  it("liest Europe/Berlin, solange nichts gesetzt ist", async () => {
    const { leseZeitzone } = await import("@/app/m/portal/_lib/einstellungen");
    expect(leseZeitzone()).toBe("Europe/Berlin");
  });

  it("speichert die Zone und setzt sie sofort für den Prozess", async () => {
    const { leseZeitzone, setzeZeitzone } = await import("@/app/m/portal/_lib/einstellungen");
    const { zeitzone } = await import("@/core/zeit");
    await setzeZeitzone("Europe/Lisbon");
    expect(leseZeitzone()).toBe("Europe/Lisbon");
    expect(zeitzone()).toBe("Europe/Lisbon");
  });

  it("nimmt UTC an, obwohl V8 sie nicht unter den IANA-Zonen führt", async () => {
    const { leseZeitzone, setzeZeitzone } = await import("@/app/m/portal/_lib/einstellungen");
    await setzeZeitzone("UTC");
    expect(leseZeitzone()).toBe("UTC");
  });

  it("weist eine unbekannte Zone ab und lässt die alte stehen", async () => {
    const { leseZeitzone, setzeZeitzone } = await import("@/app/m/portal/_lib/einstellungen");
    const { zeitzone } = await import("@/core/zeit");
    await expect(setzeZeitzone("Mars/Olympus_Mons")).rejects.toThrow("Unbekannte Zeitzone");
    expect(leseZeitzone()).toBe("Europe/Berlin");
    expect(zeitzone()).toBe("Europe/Berlin");
  });

  it("fällt bei einem gespeicherten, unbekannten Namen auf den Standard zurück", async () => {
    const { leseZeitzone } = await import("@/app/m/portal/_lib/einstellungen");
    const { getDb } = await import("@/app/m/portal/_db/client");
    getDb().insert(schema.einstellungen).values({ schluessel: "zeitzone", wert: "Mars/Olympus_Mons" }).run();
    expect(leseZeitzone()).toBe("Europe/Berlin");
  });
});

describe("Wartungshinweis", () => {
  it("ist aus, solange nichts gespeichert ist", async () => {
    const { leseWartungshinweis } = await import("@/app/m/portal/_lib/einstellungen");
    expect(leseWartungshinweis().an).toBe(false);
  });

  it("speichert, liest zurück und zeigt sofort im Prozess an", async () => {
    const { leseWartungshinweis, setzeWartungshinweis } = await import("@/app/m/portal/_lib/einstellungen");
    const { wartungshinweisText } = await import("@/core/wartungshinweis");
    await setzeWartungshinweis({ an: true, text: "Heute ab 18 Uhr Wartung." });
    expect(leseWartungshinweis()).toEqual({ an: true, text: "Heute ab 18 Uhr Wartung." });
    expect(wartungshinweisText()).toBe("Heute ab 18 Uhr Wartung.");

    await setzeWartungshinweis({ an: false, text: "Heute ab 18 Uhr Wartung." });
    expect(leseWartungshinweis()).toEqual({ an: false, text: "Heute ab 18 Uhr Wartung." });
    expect(wartungshinweisText()).toBeNull();
  });
});
