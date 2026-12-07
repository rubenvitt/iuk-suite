import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import {
  artikel, buchungen, chargen, fahrzeugTemplates, lagerorte, sollPositionen, templatePositionen,
} from "../_db/schema";
import { HANDLAGER_ID } from "../_lib/konstanten";
import { bestandJeArtikelUndLagerort } from "../_lib/lesepfade/bestand";
import { journalZeile } from "../_lib/journalZeile";
import { zeileGegenbuchbar } from "../_lib/vorgang";
import { bewegungsArt } from "../_lib/lesepfade/statistik";

const { adminRiegel } = vi.hoisted(() => ({ adminRiegel: vi.fn<() => Promise<unknown>>() }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: () => adminRiegel() }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test - jeder Aufruf uebergibt t.db"); },
}));

import { stelleAufStueckUm } from "./packung";

const JETZT = new Date("2026-12-07T10:00:00Z");
const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };

let t: TestDb;

beforeEach(() => {
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-packung-");
  t.db.insert(lagerorte).values({ id: "fz-1", name: "RTW 1", typ: "fahrzeug", aktiv: true }).run();
  t.db.insert(artikel).values([
    { id: "art-bz", name: "BZ-Teststreifen", einheit: "Dose", fach: "D1", mindestbestand: 5, aktiv: true, createdAt: JETZT },
    { id: "art-anderer", name: "Mullbinde", einheit: "Stk.", fach: "A1", mindestbestand: 3, aktiv: true, createdAt: JETZT },
  ]).run();
  t.db.insert(chargen).values([
    { id: "ch-1", artikelId: "art-bz", chargenNr: "L1", verfall: "2027-06", createdAt: JETZT },
    { id: "ch-2", artikelId: "art-bz", chargenNr: "L2", verfall: "2027-09", createdAt: JETZT },
    { id: "ch-m", artikelId: "art-anderer", chargenNr: "M", verfall: "2099-12", createdAt: JETZT },
  ]).run();
  const b = (id: string, artikelId: string, chargeId: string, lagerortId: string, menge: number) => ({
    id, ts: JETZT, typ: "zugang" as const, artikelId, chargeId, lagerortId, menge,
    quelleTyp: "system" as const, quelleId: "seed",
  });
  t.db.insert(buchungen).values([
    b("b1", "art-bz", "ch-1", HANDLAGER_ID, 4),
    b("b2", "art-bz", "ch-2", HANDLAGER_ID, 2),
    b("b3", "art-bz", "ch-1", "fz-1", 1),
    // Eine aufgebrauchte Charge an einem Ort bekommt keine Zeile.
    b("b4", "art-bz", "ch-2", "fz-1", 3),
    { ...b("b5", "art-bz", "ch-2", "fz-1", -3), typ: "entnahme" as const },
    b("b6", "art-anderer", "ch-m", HANDLAGER_ID, 7),
  ]).run();
  t.db.insert(fahrzeugTemplates).values({ id: "tpl", name: "RTW", aktiv: true, createdAt: JETZT }).run();
  t.db.insert(templatePositionen).values([
    { id: "tp-1", templateId: "tpl", fachLabel: "Fach 1", artikelId: "art-bz", soll: 2, sollMax: 3 },
    { id: "tp-2", templateId: "tpl", fachLabel: "Fach 2", artikelId: "art-anderer", soll: 4 },
  ]).run();
  t.db.insert(sollPositionen).values([
    { id: "sp-1", fahrzeugId: "fz-1", fachLabel: "Fach 1", artikelId: "art-bz", soll: 2, sollMax: 3, templatePositionId: "tp-1" },
    { id: "sp-2", fahrzeugId: "fz-1", fachLabel: "Fach 3", artikelId: "art-bz", soll: 1 },
    { id: "sp-3", fahrzeugId: "fz-1", fachLabel: "Fach 2", artikelId: "art-anderer", soll: 4, templatePositionId: "tp-2" },
  ]).run();
});

afterEach(() => t.schliessen());

const art = (id: string) => t.db.select().from(artikel).where(eq(artikel.id, id)).get()!;
const bestand = (ort: string, id: string) => bestandJeArtikelUndLagerort(t.db).get(ort)?.get(id) ?? 0;

describe("stelleAufStueckUm — eine Dose zu 50 Stück", () => {
  it("rechnet Bestand, Soll, „OK bis“, Vorlage und Mindestbestand mal 50 und merkt sich die Packung", async () => {
    const r = await stelleAufStueckUm({ artikelId: "art-bz", faktor: 50 }, t.db);
    expect(r).toEqual({ ok: true, wert: { umgebucht: 3, soll: 2 } });

    expect(art("art-bz")).toMatchObject({
      einheit: "Stk.", packungEinheit: "Dose", packungMenge: 50, mindestbestand: 250,
    });
    expect(bestand(HANDLAGER_ID, "art-bz")).toBe(300);
    expect(bestand("fz-1", "art-bz")).toBe(50);

    const soll = t.db.select().from(sollPositionen).all();
    expect(soll.find((p) => p.id === "sp-1")).toMatchObject({ soll: 100, sollMax: 150 });
    expect(soll.find((p) => p.id === "sp-2")).toMatchObject({ soll: 50, sollMax: null });
    const tpl = t.db.select().from(templatePositionen).all();
    expect(tpl.find((p) => p.id === "tp-1")).toMatchObject({ soll: 100, sollMax: 150 });
  });

  it("fasst andere Artikel nicht an", async () => {
    await stelleAufStueckUm({ artikelId: "art-bz", faktor: 50 }, t.db);
    expect(art("art-anderer")).toMatchObject({ einheit: "Stk.", packungEinheit: null, mindestbestand: 3 });
    expect(bestand(HANDLAGER_ID, "art-anderer")).toBe(7);
    expect(t.db.select().from(sollPositionen).all().find((p) => p.id === "sp-3")!.soll).toBe(4);
    expect(t.db.select().from(templatePositionen).all().find((p) => p.id === "tp-2")!.soll).toBe(4);
  });

  it("schreibt je Charge und Ort eine Korrektur mit festem Kommentar — keine Gegenbuchung, kein Verbrauch", async () => {
    await stelleAufStueckUm({ artikelId: "art-bz", faktor: 50 }, t.db);
    const neu = t.db.select().from(buchungen).all().filter((x) => x.referenz === "umstellung:art-bz");
    expect(neu.map((x) => [x.chargeId, x.lagerortId, x.menge]).sort()).toEqual([
      ["ch-1", "fz-1", 49], ["ch-1", HANDLAGER_ID, 196], ["ch-2", HANDLAGER_ID, 98],
    ].sort());
    for (const x of neu) {
      expect(x).toMatchObject({ typ: "korrektur", quelleTyp: "oidc", quelleId: "u-admin",
        kommentar: "Umstellung auf Stk. (1 Dose = 50 Stk.)" });
      expect(zeileGegenbuchbar(x)).toBe(false);
      expect(journalZeile(x).typText).toBe("Korrektur");
      expect(bewegungsArt({ typ: x.typ, klasse: "", summe: x.menge }, x.lagerortId === "fz-1")).toBeNull();
    }
  });

  it("nimmt eine andere Stückeinheit an", async () => {
    const r = await stelleAufStueckUm({ artikelId: "art-bz", faktor: 10, einheit: "Beutel" }, t.db);
    expect(r.ok).toBe(true);
    expect(art("art-bz")).toMatchObject({ einheit: "Beutel", packungEinheit: "Dose", packungMenge: 10 });
  });

  it("stellt nur einmal um: ein zweiter Lauf multipliziert nicht noch einmal", async () => {
    await stelleAufStueckUm({ artikelId: "art-bz", faktor: 50 }, t.db);
    const r = await stelleAufStueckUm({ artikelId: "art-bz", faktor: 50, einheit: "Paar" }, t.db);
    expect(r).toMatchObject({ ok: false, fehler: expect.stringMatching(/schon umgestellt/) });
    expect(bestand(HANDLAGER_ID, "art-bz")).toBe(300);
  });

  it("weist dieselbe Einheit ab (auch ohne Punkt und in anderer Schreibung)", async () => {
    const r = await stelleAufStueckUm({ artikelId: "art-anderer", faktor: 10, einheit: "stk" }, t.db);
    expect(r).toMatchObject({ ok: false, feldFehler: { einheit: expect.any(String) } });
    expect(art("art-anderer").packungMenge).toBeNull();
  });

  it.each([1, 0, 1001, 2.5])("weist den Faktor %s ab und ändert nichts", async (faktor) => {
    const r = await stelleAufStueckUm({ artikelId: "art-bz", faktor }, t.db);
    expect(r).toMatchObject({ ok: false, feldFehler: { faktor: expect.any(String) } });
    expect(art("art-bz").einheit).toBe("Dose");
  });

  it("meldet einen unbekannten Artikel", async () => {
    const r = await stelleAufStueckUm({ artikelId: "weg", faktor: 50 }, t.db);
    expect(r).toMatchObject({ ok: false, fehler: expect.stringMatching(/gibt es nicht/) });
  });

  it("verlangt die Verwaltung", async () => {
    adminRiegel.mockRejectedValue(new Error("kein Zugang"));
    await expect(stelleAufStueckUm({ artikelId: "art-bz", faktor: 50 }, t.db)).rejects.toThrow();
    expect(art("art-bz").einheit).toBe("Dose");
  });
});
