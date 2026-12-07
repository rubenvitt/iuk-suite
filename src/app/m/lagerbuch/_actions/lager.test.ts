/**
 * IDA-450 — Bund-Lager: Zuordnung je Einheit, Fach/Mindestmenge je Lager, Umbuchen mit
 * Begründung, und die Schreibpfade, die seit dem zweiten Lager je Einheit unterscheiden.
 */
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { artikel, buchungen, chargen, lagerArtikel, lagerorte } from "../_db/schema";
import { BUNDLAGER_ID, ENTNAHMEBOX_ID, HANDLAGER_ID } from "../_lib/konstanten";
import { bestellvorschlag } from "../_lib/lesepfade/bestellung";
import {
  lagerArtikelDaten, lagerListe, versorgungslager, versorgungslagerJeEinheit,
} from "../_lib/lesepfade/lager";
import { lagerOrte, wareneingangsZiele } from "../_lib/lesepfade/orte";
import { auffuellenAusHandlagerTx, inEntnahmeboxTx } from "../_lib/schreibpfade/einheitBewegung";
import { LAGERWECHSEL_PRAEFIX } from "../_lib/vorgang";

const { adminRiegel, revalidiert } = vi.hoisted(() => ({
  adminRiegel: vi.fn<() => Promise<unknown>>(),
  revalidiert: [] as string[],
}));

vi.mock("next/cache", () => ({
  revalidatePath: (pfad: string) => { revalidiert.push(pfad); },
}));
vi.mock("../_lib/zugang", () => ({
  requireLagerbuchAdmin: () => adminRiegel(),
}));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test - jeder Aufruf uebergibt t.db"); },
}));

import { markiereBestellt } from "./bestellung";
import { lagerArtikelSpeichern, versorgungslagerSetzen, zwischenLagernUmbuchen } from "./lager";

const JETZT = new Date("2026-12-07T10:00:00Z");
const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };
const QUELLE = { quelleTyp: "system" as const, quelleId: "test" };

let t: TestDb;

beforeEach(() => {
  revalidiert.length = 0;
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-lager-");
  t.db.insert(artikel).values({
    id: "art-1", name: "Kühlkompresse", einheit: "Stk", fach: "H-01",
    mindestbestand: 4, aktiv: true, createdAt: JETZT, kategorie: null, bestelltAt: null,
  }).run();
  t.db.insert(lagerorte).values([
    { id: "ktw-bund", name: "KTW Bund", typ: "fahrzeug", aktiv: true, versorgungslagerId: BUNDLAGER_ID },
    { id: "rtw-1", name: "RTW 1", typ: "fahrzeug", aktiv: true },
  ]).run();
});
afterEach(() => {
  t.schliessen();
  vi.clearAllMocks();
});

let zaehler = 0;
function zugang(ort: string, menge: number, verfall = "2030-01-01", artikelId = "art-1"): string {
  const chargeId = `ch-${++zaehler}`;
  t.db.insert(chargen).values({ id: chargeId, artikelId, chargenNr: chargeId, verfall, createdAt: JETZT }).run();
  t.db.insert(buchungen).values({
    id: `b-${zaehler}`, ts: JETZT, typ: "zugang", artikelId, chargeId, lagerortId: ort, menge,
    quelleTyp: "system", quelleId: "seed", referenz: null, kommentar: null,
  }).run();
  return chargeId;
}

function bestandAn(ort: string, artikelId = "art-1"): number {
  return t.db.select().from(buchungen).all()
    .filter((b) => b.lagerortId === ort && b.artikelId === artikelId)
    .reduce((s, b) => s + b.menge, 0);
}

describe("Lager und Zuordnung (Lesepfad)", () => {
  it("die Migration legt das Bund-Lager als zweite Wurzel an, Handlager zuerst", () => {
    expect(lagerListe(t.db)).toEqual([
      { id: HANDLAGER_ID, name: "Handlager" },
      { id: BUNDLAGER_ID, name: "Bund-Lager" },
    ]);
    const zeile = t.db.select().from(lagerorte).where(eq(lagerorte.id, BUNDLAGER_ID)).get();
    expect(zeile).toMatchObject({ typ: "lager", parentId: null, aktiv: true });
  });

  it("eine Einheit ohne Zuordnung wird aus dem Handlager versorgt, ein fremder Wert ebenso", () => {
    expect(versorgungslager(t.db, "rtw-1").id).toBe(HANDLAGER_ID);
    expect(versorgungslager(t.db, "ktw-bund").id).toBe(BUNDLAGER_ID);
    // Ein Wert, der auf einen Ort zeigt, der kein Lager ist, darf den Check nicht ohne Quelle lassen.
    t.db.update(lagerorte).set({ versorgungslagerId: ENTNAHMEBOX_ID }).where(eq(lagerorte.id, "rtw-1")).run();
    expect(versorgungslager(t.db, "rtw-1").id).toBe(HANDLAGER_ID);
    expect(versorgungslagerJeEinheit(t.db).get("rtw-1")).toBe(HANDLAGER_ID);
    expect(versorgungslagerJeEinheit(t.db).get("ktw-bund")).toBe(BUNDLAGER_ID);
  });

  it("die Lagerbereiche trennen sich: ein Bund-Schrank gehört zum Bund-Lager, nicht zum Handlager", () => {
    t.db.insert(lagerorte).values({
      id: "bund-schrank", name: "Regal B", typ: "lager", aktiv: true, parentId: BUNDLAGER_ID,
    }).run();
    expect([...lagerOrte(t.db, BUNDLAGER_ID)].sort()).toEqual(["bund-schrank", BUNDLAGER_ID]);
    expect(lagerOrte(t.db, HANDLAGER_ID)).not.toContain("bund-schrank");
    expect(lagerOrte(t.db, HANDLAGER_ID)).not.toContain(BUNDLAGER_ID);
  });

  it("Wareneingang kann ins Bund-Lager und in seine Schränke", () => {
    t.db.insert(lagerorte).values({
      id: "bund-schrank", name: "Regal B", typ: "lager", aktiv: true, parentId: BUNDLAGER_ID,
    }).run();
    const ziele = wareneingangsZiele(t.db).map((z) => z.id);
    expect(ziele).toContain(BUNDLAGER_ID);
    expect(ziele).toContain("bund-schrank");
    expect(ziele).toContain(HANDLAGER_ID);
  });

  it("Fach und Mindestmenge: für den Handlager vom Artikel, sonst aus lager_artikel", () => {
    expect(lagerArtikelDaten(t.db, HANDLAGER_ID).get("art-1")).toMatchObject({ fach: "H-01", mindestbestand: 4 });
    expect(lagerArtikelDaten(t.db, BUNDLAGER_ID).get("art-1")).toBeUndefined();
  });
});

describe("Riegel", () => {
  it("jede der drei Actions ruft den Admin-Riegel vor der Validierung", async () => {
    for (const aufruf of [
      () => versorgungslagerSetzen({}, t.db),
      () => lagerArtikelSpeichern({}, t.db),
      () => zwischenLagernUmbuchen({}, t.db),
    ]) {
      const fehler = new Error("Riegel");
      adminRiegel.mockRejectedValueOnce(fehler);
      await expect(aufruf()).rejects.toBe(fehler);
    }
    expect(t.db.select().from(lagerArtikel).all()).toEqual([]);
  });
});

describe("versorgungslagerSetzen", () => {
  it("stellt eine Einheit aufs Bund-Lager und zurück; der Handlager steht als null", async () => {
    expect(await versorgungslagerSetzen({ einheitId: "rtw-1", lagerId: BUNDLAGER_ID }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "rtw-1")).get()?.versorgungslagerId)
      .toBe(BUNDLAGER_ID);
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/fahrzeuge/[id]");

    expect(await versorgungslagerSetzen({ einheitId: "rtw-1", lagerId: HANDLAGER_ID }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "rtw-1")).get()?.versorgungslagerId).toBeNull();
  });

  it("weist ein Lager als Einheit und ein unbekanntes Lager ab", async () => {
    expect(await versorgungslagerSetzen({ einheitId: HANDLAGER_ID, lagerId: BUNDLAGER_ID }, t.db))
      .toMatchObject({ ok: false });
    expect(await versorgungslagerSetzen({ einheitId: "rtw-1", lagerId: ENTNAHMEBOX_ID }, t.db))
      .toMatchObject({ ok: false });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, HANDLAGER_ID)).get()?.versorgungslagerId)
      .toBeNull();
  });
});

describe("lagerArtikelSpeichern", () => {
  it("legt Fach und Mindestmenge im Bund-Lager an und ändert sie, ohne den Handlager zu berühren", async () => {
    expect(await lagerArtikelSpeichern({
      lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: " B-07 ", mindestbestand: 10,
    }, t.db)).toEqual({ ok: true });
    expect(await lagerArtikelSpeichern({
      lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "B-08", mindestbestand: "12",
    }, t.db)).toEqual({ ok: true });

    const zeilen = t.db.select().from(lagerArtikel).all();
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]).toMatchObject({ lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "B-08", mindestbestand: 12 });
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get())
      .toMatchObject({ fach: "H-01", mindestbestand: 4 });
  });

  it("weist den Handlager ab — dort stehen Fach und Mindestmenge am Artikel", async () => {
    const erg = await lagerArtikelSpeichern({
      lagerId: HANDLAGER_ID, artikelId: "art-1", fach: "X", mindestbestand: 1,
    }, t.db);
    expect(erg).toMatchObject({ ok: false });
    expect(t.db.select().from(lagerArtikel).all()).toEqual([]);
  });
});

describe("Bestellvorschlag und „bestellt“ je Lager", () => {
  it("rechnet Bestand und Mindestmenge des gewählten Lagers", async () => {
    zugang(HANDLAGER_ID, 10);
    zugang(BUNDLAGER_ID, 1);
    await lagerArtikelSpeichern({ lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "B-1", mindestbestand: 5 }, t.db);

    expect(bestellvorschlag(t.db, HANDLAGER_ID)).toEqual([]);
    expect(bestellvorschlag(t.db, BUNDLAGER_ID)).toEqual([expect.objectContaining({
      id: "art-1", fach: "B-1", bestand: 1, mindestbestand: 5, bestellt: false,
    })]);
  });

  it("„bestellt“ im Bund-Lager steht an der Lagerzeile, nicht am Artikel", async () => {
    zugang(BUNDLAGER_ID, 1);
    await lagerArtikelSpeichern({ lagerId: BUNDLAGER_ID, artikelId: "art-1", fach: "", mindestbestand: 5 }, t.db);
    const erg = await markiereBestellt({ artikelIds: ["art-1"], bestellt: true, lagerId: BUNDLAGER_ID }, t.db);
    expect(erg).toMatchObject({ ok: true });

    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()?.bestelltAt).toBeNull();
    expect(bestellvorschlag(t.db, BUNDLAGER_ID)[0]?.bestellt).toBe(true);
    expect(t.db.select().from(lagerArtikel)
      .where(and(eq(lagerArtikel.lagerId, BUNDLAGER_ID), eq(lagerArtikel.artikelId, "art-1"))).get()?.bestelltAt)
      .toBeInstanceOf(Date);
  });
});

describe("zwischenLagernUmbuchen", () => {
  it("bucht FEFO aus dem Handlager in die Wurzel des Bund-Lagers, mit Begründung an beiden Legs", async () => {
    zugang(HANDLAGER_ID, 3, "2029-01-01");
    zugang(HANDLAGER_ID, 5, "2028-01-01");
    const erg = await zwischenLagernUmbuchen({
      artikelId: "art-1", vonLagerId: HANDLAGER_ID, nachLagerId: BUNDLAGER_ID, menge: 6,
      begruendung: "Bund-KTW morgen im Einsatz",
    }, t.db);
    expect(erg).toEqual({ ok: true, wert: { umgebucht: 6 } });
    expect(bestandAn(HANDLAGER_ID)).toBe(2);
    expect(bestandAn(BUNDLAGER_ID)).toBe(6);

    const legs = t.db.select().from(buchungen).all().filter((b) => b.kommentar === "Bund-KTW morgen im Einsatz");
    expect(legs.length).toBeGreaterThanOrEqual(2);
    for (const leg of legs) expect(leg.referenz?.startsWith(LAGERWECHSEL_PRAEFIX)).toBe(true);
    expect(legs.every((l) => l.quelleTyp === "oidc" && l.quelleId === "u-admin")).toBe(true);
  });

  it("bucht nichts, wenn im Quell-Lager zu wenig liegt — abgewiesen, nicht gekappt", async () => {
    zugang(BUNDLAGER_ID, 2);
    const vorher = t.db.select().from(buchungen).all().length;
    const erg = await zwischenLagernUmbuchen({
      artikelId: "art-1", vonLagerId: BUNDLAGER_ID, nachLagerId: HANDLAGER_ID, menge: 3,
      begruendung: "zurück ins Handlager",
    }, t.db);
    expect(erg).toMatchObject({ ok: false });
    expect(t.db.select().from(buchungen).all().length).toBe(vorher);
  });

  it("verlangt eine Begründung und zwei verschiedene Lager", async () => {
    zugang(HANDLAGER_ID, 5);
    expect(await zwischenLagernUmbuchen({
      artikelId: "art-1", vonLagerId: HANDLAGER_ID, nachLagerId: BUNDLAGER_ID, menge: 1, begruendung: " ",
    }, t.db)).toMatchObject({ ok: false, feldFehler: { begruendung: expect.any(String) } });
    expect(await zwischenLagernUmbuchen({
      artikelId: "art-1", vonLagerId: HANDLAGER_ID, nachLagerId: HANDLAGER_ID, menge: 1, begruendung: "lange genug",
    }, t.db)).toMatchObject({ ok: false });
    expect(bestandAn(BUNDLAGER_ID)).toBe(0);
  });
});

describe("Schreibpfade je Versorgungslager", () => {
  it("der Check füllt einen Bund-KTW aus dem Bund-Lager, nicht aus dem Handlager", () => {
    zugang(HANDLAGER_ID, 10);
    zugang(BUNDLAGER_ID, 3);
    t.db.transaction((tx) => auffuellenAusHandlagerTx(tx, {
      artikelId: "art-1", menge: 2, fahrzeugId: "ktw-bund", quelle: QUELLE, referenz: "check:x",
    }));
    expect(bestandAn("ktw-bund")).toBe(2);
    expect(bestandAn(BUNDLAGER_ID)).toBe(1);
    expect(bestandAn(HANDLAGER_ID)).toBe(10);
  });

  it("reicht das Bund-Lager nicht, nennt die Absage das Bund-Lager und bucht nichts", () => {
    zugang(HANDLAGER_ID, 10);
    zugang(BUNDLAGER_ID, 1);
    expect(() => t.db.transaction((tx) => auffuellenAusHandlagerTx(tx, {
      artikelId: "art-1", menge: 2, fahrzeugId: "ktw-bund", quelle: QUELLE, referenz: "check:x",
    }))).toThrow(/Im Bund-Lager liegen/);
    expect(bestandAn("ktw-bund")).toBe(0);
  });

  it("eine Einheit am Handlager füllt weiter aus dem Handlager", () => {
    zugang(HANDLAGER_ID, 10);
    zugang(BUNDLAGER_ID, 3);
    t.db.transaction((tx) => auffuellenAusHandlagerTx(tx, {
      artikelId: "art-1", menge: 2, fahrzeugId: "rtw-1", quelle: QUELLE, referenz: "check:y",
    }));
    expect(bestandAn(HANDLAGER_ID)).toBe(8);
    expect(bestandAn(BUNDLAGER_ID)).toBe(3);
  });

  it("ein Bund-KTW gibt nichts in die Entnahmebox — der Überschuss bleibt an Bord", () => {
    zugang("ktw-bund", 4);
    expect(() => t.db.transaction((tx) => inEntnahmeboxTx(tx, {
      fahrzeugId: "ktw-bund", artikelId: "art-1", menge: 1, quelle: QUELLE,
    }))).toThrow(/bleibt an Bord/);
    expect(bestandAn("ktw-bund")).toBe(4);
    expect(bestandAn(ENTNAHMEBOX_ID)).toBe(0);
  });
});
