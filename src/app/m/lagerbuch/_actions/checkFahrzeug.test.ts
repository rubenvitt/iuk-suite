import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { checks, geraete, lagerorte, maengel } from "../_db/schema";
import { VOLLE_REICHWEITE } from "../_lib/helferBereich";

/**
 * IDA-449/IDA-490 — DER FRÜHERE SCHRITT „FAHRZEUG" IM ABSCHLUSS. Seit IDA-490 prüft die
 * Fahrzeugverwaltung das Fahrzeug selbst. Ein Entwurf von vorher (IDA-358) darf `fahrzeugPruefung`
 * noch tragen: der Check kommt an, das Feld wird nicht gelesen, und die Fahrzeugverwaltung bleibt
 * unberührt (ihre Attrappe wirft).
 */

const { riegel } = vi.hoisted(() => ({
  riegel: vi.fn<(db: unknown) => Promise<unknown>>(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/helferZugang", () => ({ requireHelferSchreibend: (db: unknown) => riegel(db) }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => new Proxy({}, {
  get: () => () => { throw new Error("Der Check des Lagerbuchs schreibt nicht in die Fahrzeugverwaltung"); },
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
  t = migrierteTestDb();
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "RTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "stamm-rtw" },
  ]).run();
});
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

const leer = { positionen: [], geraete: [], flaschen: [], verfaelle: [] };
const ALT = {
  punkte: [{ punkt: "oel", antwort: "mangel", bemerkung: "tropft" }, { punkt: "kraftstoff", stufe: "viertel" }],
  km: 84_210,
};
const ergebnisJson = () => JSON.parse(t.db.select().from(checks).get()!.ergebnis!) as Record<string, unknown>;

describe("checkAbschluss — der frühere Schritt „Fahrzeug“ (IDA-490)", () => {
  it("ein Entwurf von vorher mit Fahrzeugteil kommt an; der Teil wird nicht gelesen", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: ALT }, t.db);
    expect(r.ok).toBe(true);
    expect(r.ok && "fahrzeug" in r.wert).toBe(false);
    expect(ergebnisJson().fahrzeug).toBeUndefined();
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("auch ein Fahrzeugteil in fremder Form hält den Check nicht auf", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, fahrzeugPruefung: "irgendwas" }, t.db);
    expect(r.ok).toBe(true);
  });

  it("ein Erste-Hilfe-Kasten läuft als Geräteantwort und meldet wie ein Gerät", async () => {
    t.db.insert(geraete).values({ id: "g-eh", typ: "objekt", name: "KFZ-Verbandkasten", lagerortId: "fz-1", aktiv: true, createdAt: new Date() }).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, geraete: [{ geraetId: "g-eh", vorhanden: false }],
    }, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    expect(t.db.select().from(maengel).where(eq(maengel.geraetId, "g-eh")).all()).toHaveLength(1);
  });
});
