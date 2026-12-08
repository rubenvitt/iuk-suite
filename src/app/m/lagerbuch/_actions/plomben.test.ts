import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { checks, lagerorte, newId, plomben } from "../_db/schema";

const { adminRiegel } = vi.hoisted(() => ({ adminRiegel: vi.fn<() => Promise<unknown>>() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: () => adminRiegel() }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));

import { plombeAendern, plombeAnlegen, plombeLoeschen, pruefePlombeLoeschbar } from "./plomben";
import { loescheElement } from "./loeschen";

let t: TestDb;

beforeEach(() => {
  adminRiegel.mockResolvedValue({ sub: "u-admin", groups: ["lagerbuch"], name: "A", email: null });
  t = migrierteTestDb();
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "KTW 1", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" },
  ]).run();
});
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

const zeile = (id: string) => t.db.select().from(plomben).where(eq(plomben.id, id)).get()!;

describe("plombeAnlegen", () => {
  it("legt eine Plombe ohne Nummer an — gesetzt wird im Vollcheck", async () => {
    const r = await plombeAnlegen({ lagerortId: "fz-1", bezeichnung: " Medizinkoffer ", fachLabel: "Koffer" }, t.db);
    expect(r.ok).toBe(true);
    const p = zeile(r.ok ? r.wert.id : "");
    expect(p).toMatchObject({ bezeichnung: "Medizinkoffer", fachLabel: "Koffer", nummer: null, aktiv: true });
  });

  it("ein leeres Fach heisst „kein Fach“", async () => {
    const r = await plombeAnlegen({ lagerortId: "fz-1", bezeichnung: "Tasche", fachLabel: "" }, t.db);
    expect(zeile(r.ok ? r.wert.id : "").fachLabel).toBeNull();
  });

  it("weist eine unbekannte Einheit und eine leere Bezeichnung ab", async () => {
    expect((await plombeAnlegen({ lagerortId: "gibt-es-nicht", bezeichnung: "X", fachLabel: null }, t.db)).ok).toBe(false);
    expect((await plombeAnlegen({ lagerortId: "fz-1", bezeichnung: "  ", fachLabel: null }, t.db)).ok).toBe(false);
  });

  it("laeuft nur fuer die Verwaltung", async () => {
    adminRiegel.mockRejectedValueOnce(new Error("kein Lagerbuch-Admin"));
    await expect(plombeAnlegen({ lagerortId: "fz-1", bezeichnung: "X", fachLabel: null }, t.db)).rejects.toThrow();
  });
});

describe("plombeAendern", () => {
  beforeEach(() => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz-1", bezeichnung: "Koffer", fachLabel: "Koffer",
      nummer: "123", gesetztAt: new Date(), createdAt: new Date(),
    }).run();
  });

  // IDA-457: das Fach sagt nur, wo die Plombe sitzt — sie bezeugt es nicht, also bleibt sie stehen.
  it("ein anderes Fach laesst Nummer und Setzdatum stehen", async () => {
    expect((await plombeAendern({ id: "pl", lagerortId: "fz-1", fachLabel: "Fach 2" }, t.db)).ok).toBe(true);
    expect(zeile("pl")).toMatchObject({ fachLabel: "Fach 2", nummer: "123" });
    expect(zeile("pl").gesetztAt).not.toBeNull();
  });

  it("stilllegen laesst die Nummer stehen, reaktivieren oeffnet sie", async () => {
    await plombeAendern({ id: "pl", lagerortId: "fz-1", aktiv: false }, t.db);
    expect(zeile("pl")).toMatchObject({ aktiv: false, nummer: "123" });
    await plombeAendern({ id: "pl", lagerortId: "fz-1", aktiv: true }, t.db);
    expect(zeile("pl")).toMatchObject({ aktiv: true, nummer: null });
  });

  it("findet keine Plombe ueber eine fremde Einheit", async () => {
    t.db.insert(lagerorte).values({ id: "fz-2", name: "MTW", typ: "fahrzeug", aktiv: true }).run();
    const r = await plombeAendern({ id: "pl", lagerortId: "fz-2", aktiv: false }, t.db);
    expect(r.ok).toBe(false);
    expect(zeile("pl").aktiv).toBe(true);
  });
});

describe("plombeAendern — umbenennen (IDA-429)", () => {
  beforeEach(() => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz-1", bezeichnung: "Ampularium", fachLabel: "Ampullarium",
      nummer: "123", gesetztAt: new Date(), createdAt: new Date(),
    }).run();
  });

  it("ein neuer Name laesst die Plombe zu", async () => {
    expect((await plombeAendern({ id: "pl", lagerortId: "fz-1", bezeichnung: " Ampullarium " }, t.db)).ok).toBe(true);
    expect(zeile("pl")).toMatchObject({ bezeichnung: "Ampullarium", fachLabel: "Ampullarium", nummer: "123" });
  });

  it("Name und unveraendertes Fach zusammen oeffnen sie auch nicht", async () => {
    await plombeAendern({ id: "pl", lagerortId: "fz-1", bezeichnung: "Neu", fachLabel: "Ampullarium" }, t.db);
    expect(zeile("pl")).toMatchObject({ bezeichnung: "Neu", nummer: "123" });
  });

  it("weist einen leeren Namen ab", async () => {
    const r = await plombeAendern({ id: "pl", lagerortId: "fz-1", bezeichnung: "  " }, t.db);
    expect(r.ok).toBe(false);
    expect(zeile("pl").bezeichnung).toBe("Ampularium");
  });
});

describe("plombeLoeschen (IDA-429)", () => {
  const check = (ergebnis: unknown, fahrzeugId = "fz-1") => t.db.insert(checks).values({
    id: newId(), fahrzeugId, quelleTyp: "oidc", quelleId: "u-admin",
    startedAt: new Date(), completedAt: new Date(), ergebnis: JSON.stringify(ergebnis),
  }).run();
  const v2 = (plomben: unknown[], art = "voll") => ({
    version: 2, art, positionen: [], artikel: [], geraete: [], flaschen: [], verfall: [], plomben,
  });

  beforeEach(() => {
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz-1", bezeichnung: "Ampularium", fachLabel: null, createdAt: new Date(),
    }).run();
  });

  it("loescht eine Plombe, die kein Check kennt", async () => {
    // Ein Check ohne diese Plombe zaehlt nicht.
    check(v2([{ plombeId: "andere", bezeichnung: "X", gesetzt: "1" }]));
    expect(await pruefePlombeLoeschbar({ id: "pl", lagerortId: "fz-1" }, t.db))
      .toEqual({ ok: true, wert: { loeschbar: true } });
    expect(await plombeLoeschen({ id: "pl", lagerortId: "fz-1" }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(plomben).all()).toEqual([]);
  });

  it("lehnt ab, sobald ein Check sie gesetzt oder abgelesen hat", async () => {
    check(v2([{ plombeId: "pl", bezeichnung: "Ampularium", gesetzt: "1" }]));
    check(v2([{ plombeId: "pl", erwartet: "1", gelesen: "1", intakt: true }], "kurz"));
    const geprueft = await pruefePlombeLoeschbar({ id: "pl", lagerortId: "fz-1" }, t.db);
    expect(geprueft).toEqual({
      ok: true,
      wert: {
        loeschbar: false,
        grund: "Noch mit 2 Checks verknüpft — Löschen würde den Nachweis zerstören.",
        kannDeaktivieren: true,
      },
    });
    const r = await plombeLoeschen({ id: "pl", lagerortId: "fz-1" }, t.db);
    expect(r).toEqual({ ok: false, fehler: "Noch mit 2 Checks verknüpft — Löschen würde den Nachweis zerstören." });
    expect(zeile("pl")).toBeTruthy();
  });

  it("loescht nichts ueber eine fremde Einheit", async () => {
    t.db.insert(lagerorte).values({ id: "fz-2", name: "MTW", typ: "fahrzeug", aktiv: true }).run();
    const r = await plombeLoeschen({ id: "pl", lagerortId: "fz-2" }, t.db);
    expect(r.ok).toBe(false);
    expect(zeile("pl")).toBeTruthy();
  });

  it("laeuft nur fuer die Verwaltung", async () => {
    adminRiegel.mockRejectedValueOnce(new Error("kein Lagerbuch-Admin"));
    await expect(plombeLoeschen({ id: "pl", lagerortId: "fz-1" }, t.db)).rejects.toThrow();
    adminRiegel.mockRejectedValueOnce(new Error("kein Lagerbuch-Admin"));
    await expect(pruefePlombeLoeschbar({ id: "pl", lagerortId: "fz-1" }, t.db)).rejects.toThrow();
    expect(zeile("pl")).toBeTruthy();
  });
});

describe("eine Einheit loeschen", () => {
  it("nimmt ihre Plomben mit", async () => {
    await plombeAnlegen({ lagerortId: "fz-1", bezeichnung: "Koffer", fachLabel: null }, t.db);
    expect(await loescheElement("lagerort", "fz-1", t.db)).toEqual({ ok: true });
    expect(t.db.select().from(plomben).all()).toEqual([]);
  });
});
