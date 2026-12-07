import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { checks, geraete, lagerorte, maengel } from "../_db/schema";
import { VOLLE_REICHWEITE } from "../_lib/helferBereich";

/**
 * IDA-449 — DER SCHRITT „FAHRZEUG" IM ABSCHLUSS. Eigene Datei neben `check.test.ts`, weil hier die
 * Fahrzeugverwaltung als Attrappe steht (Art, Kilometerstand, Übernahme in die Akte); ihre Datenbank
 * öffnet dieser Lauf nie.
 */

const { riegel, fahrzeugFuerCheck, kilometerAusCheck } = vi.hoisted(() => ({
  riegel: vi.fn<(db: unknown) => Promise<unknown>>(),
  fahrzeugFuerCheck: vi.fn<(id: string) => { art: "fahrzeug" | "anhaenger"; km: number | null } | null>(),
  kilometerAusCheck: vi.fn<(id: string, km: number) => string>(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/helferZugang", () => ({ requireHelferSchreibend: (db: unknown) => riegel(db) }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({
  fahrzeugFuerCheck: (id: string) => fahrzeugFuerCheck(id),
  kilometerAusCheck: (id: string, km: number) => kilometerAusCheck(id, km),
}));

import { checkAbschluss } from "./check";

let t: TestDb;

beforeEach(() => {
  riegel.mockResolvedValue({
    ok: true,
    zugang: {
      herkunft: "token" as const, tokenId: "tk1", code: "482-137", label: "RTW 1",
      laeuftAb: new Date(Date.now() + 3_600_000), fahrzeugBindung: null, reichweite: VOLLE_REICHWEITE,
    },
  });
  fahrzeugFuerCheck.mockReturnValue({ art: "fahrzeug", km: 84_000 });
  kilometerAusCheck.mockReturnValue("uebernommen");
  t = migrierteTestDb();
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "stamm-rtw" },
    { id: "fz-lose", name: "MTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" },
    { id: "anh", name: "Anhänger", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "stamm-anh" },
    { id: "tasche", name: "Rucksack", typ: "fahrzeug", aktiv: true, einheitenart: "tasche" },
  ]).run();
});
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

const leer = { positionen: [], geraete: [], flaschen: [], verfaelle: [] };
const ALLES_OK = [
  { punkt: "wasser", antwort: "ok" }, { punkt: "oel", antwort: "ok" }, { punkt: "licht", antwort: "ok" },
  { punkt: "kraftstoff", stufe: "voll" }, { punkt: "elektrik", antwort: "ok" },
  { punkt: "erstehilfe", antwort: "ok" }, { punkt: "reifen", antwort: "ok" },
];
const mit = (punkt: string, ersatz: Record<string, unknown>) =>
  ALLES_OK.map((p) => (p.punkt === punkt ? { punkt, ...ersatz } : p));
const ergebnisJson = () => JSON.parse(t.db.select().from(checks).get()!.ergebnis!) as {
  fahrzeug?: { art: string; punkte: { punkt: string; antwort: string; stufe?: string }[]; km?: number; kmAkte?: string };
};

describe("checkAbschluss — Schritt „Fahrzeug“ (IDA-449)", () => {
  it("speichert jeden Punkt, den Kilometerstand und dass er in die Akte ging", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: ALLES_OK, km: 84_210 } }, t.db);
    expect(r.ok).toBe(true);
    expect(kilometerAusCheck).toHaveBeenCalledWith("stamm-rtw", 84_210);
    const f = ergebnisJson().fahrzeug!;
    expect(f.art).toBe("fahrzeug");
    expect(f.punkte.map((p) => p.punkt)).toEqual(["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen"]);
    expect(f.punkte.find((p) => p.punkt === "kraftstoff")).toEqual({ punkt: "kraftstoff", antwort: "ok", stufe: "voll" });
    expect(f.km).toBe(84_210);
    expect(f.kmAkte).toBe("uebernommen");
    expect(r.ok && r.wert.fahrzeug).toEqual({ maengel: 0, nachgefuellt: [], tankGelb: false, km: 84_210, kmAkte: "uebernommen" });
  });

  it("ein Mangel wird eine Mängelmeldung an der Einheit — ein zweiter Check legt keine zweite an", async () => {
    const nutzlast = { fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: mit("oel", { antwort: "mangel", bemerkung: "tropft" }), km: 84_210 } };
    const r = await checkAbschluss(nutzlast, t.db);
    expect(r.ok && r.wert.fahrzeug?.maengel).toBe(1);
    const m = t.db.select().from(maengel).all();
    expect(m).toHaveLength(1);
    expect(m[0].lagerortId).toBe("fz-1");
    expect(m[0].beschreibung).toBe("Fahrzeug-Check, Öl: tropft");
    expect(m[0].punkte).toEqual(["Etwas anderes"]);
    expect(m[0].checkId).toBe(r.ok ? r.wert.checkId : null);

    const zweiter = await checkAbschluss({ ...nutzlast, fahrzeugPruefung: { ...nutzlast.fahrzeugPruefung, punkte: mit("oel", { antwort: "mangel" }) } }, t.db);
    expect(zweiter.ok && zweiter.wert.fahrzeug?.maengel).toBe(1);
    expect(t.db.select().from(maengel).all()).toHaveLength(1);
  });

  it("Licht und Reifen melden unter ihrem Punkt der Mängelliste", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      fahrzeugPruefung: { punkte: mit("licht", { antwort: "mangel" }).map((p) => (p.punkt === "reifen" ? { punkt: "reifen", antwort: "mangel" } : p)), km: 1 },
    }, t.db);
    expect(t.db.select().from(maengel).all().map((m) => m.punkte[0]).sort())
      .toEqual(["Licht, Blaulicht oder Signal defekt", "Reifen oder Fahrwerk auffällig"]);
  });

  it("Tank: ½ ist gelb und kein Mangel, ¼ oder weniger ein Mangel, getankt nachgefüllt", async () => {
    const halb = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: mit("kraftstoff", { stufe: "halb" }), km: 1 } }, t.db);
    expect(halb.ok && halb.wert.fahrzeug).toMatchObject({ maengel: 0, tankGelb: true });
    const viertel = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: mit("kraftstoff", { stufe: "viertel" }), km: 1 } }, t.db);
    expect(viertel.ok && viertel.wert.fahrzeug?.maengel).toBe(1);
    expect(t.db.select().from(maengel).get()!.beschreibung).toBe("Fahrzeug-Check, Kraftstoff: Tank ¼ oder weniger");
    const getankt = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      fahrzeugPruefung: { punkte: mit("kraftstoff", { stufe: "getankt" }).map((p) => (p.punkt === "oel" ? { punkt: "oel", antwort: "nachgefuellt" } : p)), km: 1 },
    }, t.db);
    expect(getankt.ok && getankt.wert.fahrzeug?.nachgefuellt).toEqual(["Öl nachgefüllt", "getankt"]);
  });

  it("ein Kilometerstand unter der Akte: der Check steht, die Akte bleibt", async () => {
    kilometerAusCheck.mockReturnValue("niedriger");
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: ALLES_OK, km: 100 } }, t.db);
    expect(r.ok && r.wert.fahrzeug?.kmAkte).toBe("niedriger");
    expect(ergebnisJson().fahrzeug?.km).toBe(100);
  });

  it("die Fahrzeugverwaltung wirft beim Schreiben: der Check kostet es nicht", async () => {
    kilometerAusCheck.mockImplementation(() => { throw new Error("weg"); });
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: ALLES_OK, km: 100 } }, t.db);
    expect(r.ok && r.wert.fahrzeug?.kmAkte).toBe("fehler");
  });

  it("ohne Verknüpfung zur Fahrzeugverwaltung: Kilometerstand nur im Check", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-lose", ...leer, fahrzeugPruefung: { punkte: ALLES_OK, km: 5 } }, t.db);
    expect(r.ok && r.wert.fahrzeug?.kmAkte).toBe("ohneVerknuepfung");
    expect(kilometerAusCheck).not.toHaveBeenCalled();
  });

  it("Anhänger: Licht, Kupplung, Reifen und kein Kilometerstand", async () => {
    fahrzeugFuerCheck.mockReturnValue({ art: "anhaenger", km: null });
    const punkte = [{ punkt: "licht", antwort: "ok" }, { punkt: "kupplung", antwort: "ok" }, { punkt: "reifen", antwort: "ok" }];
    const r = await checkAbschluss({ fahrzeugId: "anh", ...leer, fahrzeugPruefung: { punkte, km: 999 } }, t.db);
    expect(r.ok).toBe(true);
    expect(kilometerAusCheck).not.toHaveBeenCalled();
    expect(ergebnisJson().fahrzeug).toEqual({ art: "anhaenger", punkte: punkte.map((p) => ({ ...p })) });
    // Die Liste des Fahrzeugs passt nicht auf einen Anhänger.
    const falsch = await checkAbschluss({ fahrzeugId: "anh", ...leer, fahrzeugPruefung: { punkte: ALLES_OK } }, t.db);
    expect(!falsch.ok && falsch.grund).toBe("eingabe");
  });

  it("weist einen halben Schritt, einen fehlenden Kilometerstand und eine Tasche ab — und schreibt nichts", async () => {
    for (const nutzlast of [
      { fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: ALLES_OK.slice(1), km: 1 } },
      { fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: ALLES_OK } },
      { fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: { punkte: mit("licht", { antwort: "nachgefuellt" }), km: 1 } },
      { fahrzeugId: "tasche", ...leer, fahrzeugPruefung: { punkte: ALLES_OK, km: 1 } },
    ]) {
      const r = await checkAbschluss(nutzlast, t.db);
      expect(!r.ok && r.grund).toBe("eingabe");
    }
    expect(t.db.select().from(checks).all()).toHaveLength(0);
    expect(kilometerAusCheck).not.toHaveBeenCalled();
  });

  it("ein Check ohne den Schritt (Entwurf von vorher, Tasche) läuft wie bisher", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(r.ok && r.wert.fahrzeug).toBeUndefined();
    expect(ergebnisJson().fahrzeug).toBeUndefined();
  });

  it("die Wiederholung derselben Sendung antwortet mit dem Schritt von damals", async () => {
    const sendungId = "0b6f1d1e-7d43-4d6a-9a39-5d8d2c6a1c11";
    const nutzlast = { fahrzeugId: "fz-1", ...leer, sendungId, fahrzeugPruefung: { punkte: mit("oel", { antwort: "nachgefuellt" }), km: 84_210 } };
    const erst = await checkAbschluss(nutzlast, t.db);
    const noch = await checkAbschluss(nutzlast, t.db);
    expect(noch.ok && noch.wert.fahrzeug).toEqual(erst.ok && erst.wert.fahrzeug);
    expect(kilometerAusCheck).toHaveBeenCalledTimes(1);
  });

  it("ein Erste-Hilfe-Kasten als Gerät läuft als Geräteantwort und meldet wie ein Gerät", async () => {
    t.db.insert(geraete).values({ id: "g-eh", typ: "objekt", name: "KFZ-Verbandkasten", lagerortId: "fz-1", aktiv: true, createdAt: new Date() }).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, geraete: [{ geraetId: "g-eh", vorhanden: false }],
      fahrzeugPruefung: { punkte: ALLES_OK, km: 1 },
    }, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    expect(t.db.select().from(maengel).where(eq(maengel.geraetId, "g-eh")).all()).toHaveLength(1);
  });
});
