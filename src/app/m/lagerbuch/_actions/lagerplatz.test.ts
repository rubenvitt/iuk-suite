/**
 * IDA-476 — Stammplatz und Nachfüllplatz: Schreiben am Artikel und im Bund-Lager, und was der
 * Check daraus liest.
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { artikel, buchungen, chargen, lagerArtikel, lagerorte, sollPositionen } from "../_db/schema";
import { BUNDLAGER_ID, HANDLAGER_ID } from "../_lib/konstanten";
import { sollFuerFahrzeug } from "../_lib/lesepfade/fahrzeuge";

const { adminRiegel } = vi.hoisted(() => ({ adminRiegel: vi.fn<() => Promise<unknown>>() }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: () => adminRiegel() }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf übergibt t.db"); },
}));

import { updateArtikel } from "./artikel";
import { lagerArtikelSpeichern } from "./lager";

const JETZT = new Date("2026-12-14T10:00:00Z");
const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };

let t: TestDb;

beforeEach(() => {
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-lagerplatz-");
  t.db.insert(artikel).values({
    id: "art-1", name: "Kühlkompresse", einheit: "Stk", fach: "A-01",
    mindestbestand: 4, aktiv: true, createdAt: JETZT, kategorie: null, bestelltAt: null,
  }).run();
  t.db.insert(lagerorte).values([
    { id: "hl-1", name: "Handlager 1", typ: "lager", aktiv: true, parentId: HANDLAGER_ID, sortierung: 1 },
    { id: "hl-3", name: "Handlager 3", typ: "lager", aktiv: true, parentId: HANDLAGER_ID, sortierung: 3 },
    { id: "bund-r", name: "Regal B", typ: "lager", aktiv: true, parentId: BUNDLAGER_ID },
    { id: "rtw-1", name: "RTW 1", typ: "fahrzeug", aktiv: true },
  ]).run();
  t.db.insert(sollPositionen).values({
    id: "sp1", fahrzeugId: "rtw-1", fachLabel: "Fach 1", sort: 1, artikelId: "art-1", soll: 10,
    templatePositionId: null, ueberschrieben: false, entfernt: false,
  }).run();
});
afterEach(() => {
  t.schliessen();
  vi.clearAllMocks();
});

let zaehler = 0;
function zugang(ort: string, menge: number): void {
  const chargeId = `ch-${++zaehler}`;
  t.db.insert(chargen).values({ id: chargeId, artikelId: "art-1", chargenNr: chargeId, verfall: "2030-01-01", createdAt: JETZT }).run();
  t.db.insert(buchungen).values({
    id: `b-${zaehler}`, ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId, lagerortId: ort, menge,
    quelleTyp: "system", quelleId: "seed", referenz: null, kommentar: null,
  }).run();
}

describe("Stammplatz am Artikel (Handlager)", () => {
  it("speichert Schrank, Ebene und Nachfüllplatz", async () => {
    expect(await updateArtikel("art-1", {
      schrankId: "hl-1", ebene: "2", nachfuellSchrankId: "hl-3", nachfuellEbene: 1, nachfuellFach: " c-2 ",
    }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()).toMatchObject({
      schrankId: "hl-1", ebene: 2, nachfuellSchrankId: "hl-3", nachfuellEbene: 1, nachfuellFach: "C-2",
    });
    // Leer heißt „keiner".
    expect(await updateArtikel("art-1", { nachfuellSchrankId: null, nachfuellEbene: "", nachfuellFach: "" }, t.db))
      .toEqual({ ok: true });
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()).toMatchObject({
      schrankId: "hl-1", nachfuellSchrankId: null, nachfuellEbene: null, nachfuellFach: null,
    });
  });

  it("weist einen Schrank aus einem anderen Lager und eine Ebene außerhalb ab", async () => {
    expect(await updateArtikel("art-1", { schrankId: "bund-r" }, t.db))
      .toMatchObject({ ok: false, feldFehler: { schrankId: expect.any(String) } });
    expect(await updateArtikel("art-1", { ebene: 0 }, t.db)).toMatchObject({ ok: false });
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get())
      .toMatchObject({ schrankId: null, ebene: null });
  });
});

describe("Stammplatz im Bund-Lager", () => {
  it("speichert den Platz an der Lagerzeile und nimmt keinen Handlager-Schrank", async () => {
    expect(await lagerArtikelSpeichern({
      lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "B-1", mindestbestand: 2, schrankId: "bund-r", ebene: 3,
    }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(lagerArtikel).get()).toMatchObject({ schrankId: "bund-r", ebene: 3 });
    expect(await lagerArtikelSpeichern({
      lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "B-1", mindestbestand: 2, schrankId: "hl-1",
    }, t.db)).toMatchObject({ ok: false });
  });
});

describe("Plätze im Check", () => {
  it("ohne Platz bleibt es beim alten Wort", () => {
    expect(sollFuerFahrzeug(t.db, "rtw-1")[0]!.plaetze).toMatchObject({
      stammplatz: "Handlager-Fach A-01", nachfuellplatz: null, stammBestand: null,
    });
  });

  it("nennt Stammplatz, Nachfüllplatz und den Bestand am Stamm-Schrank", async () => {
    await updateArtikel("art-1", {
      schrankId: "hl-1", ebene: 2, nachfuellSchrankId: "hl-3", nachfuellEbene: 1,
    }, t.db);
    zugang("hl-1", 3);
    zugang("hl-3", 20);
    expect(sollFuerFahrzeug(t.db, "rtw-1")[0]!.plaetze).toMatchObject({
      stammplatz: "Handlager 1, Ebene 2, Fach A-01",
      nachfuellplatz: "Handlager 3, Ebene 1",
      stammBestand: 3,
    });
  });
});
