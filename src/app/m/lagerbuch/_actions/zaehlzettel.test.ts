import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { artikel, fahrzeugTemplates, lagerorte, lagerortVerfall, sollPositionen, templatePositionen } from "../_db/schema";

const { revalidiert, adminRiegel } = vi.hoisted(() => ({
  revalidiert: [] as string[],
  adminRiegel: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("next/cache", () => ({ revalidatePath: (pfad: string) => { revalidiert.push(pfad); } }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: () => adminRiegel() }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));

import { zaehlzettelSpeichern } from "./zaehlzettel";

const JETZT = new Date("2026-12-27T10:00:00Z");
const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };

let t: TestDb;

function position(id: string, werte: Partial<typeof sollPositionen.$inferInsert> = {}) {
  t.db.insert(sollPositionen).values({
    id, fahrzeugId: "fz-1", fachLabel: "1", sort: 1, artikelId: "art-1", soll: 2,
    templatePositionId: null, ueberschrieben: false, entfernt: false, ...werte,
  }).run();
}

const zeile = (id: string) => t.db.select().from(sollPositionen).where(eq(sollPositionen.id, id)).get();
const aufDerEinheit = (fz = "fz-1") => t.db.select().from(sollPositionen)
  .where(eq(sollPositionen.fahrzeugId, fz)).all().filter((p) => !p.entfernt);

beforeEach(() => {
  revalidiert.length = 0;
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-zaehlzettel-");
  t.db.insert(fahrzeugTemplates).values({ id: "tpl-1", name: "RTW", aktiv: true, createdAt: JETZT }).run();
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "RTW 83-01", typ: "fahrzeug", kennung: null, aktiv: true, templateId: "tpl-1" },
    { id: "fz-2", name: "KTW 85-01", typ: "fahrzeug", kennung: null, aktiv: true, templateId: null },
    { id: "fz-alt", name: "KTW alt", typ: "fahrzeug", kennung: null, aktiv: false, templateId: null },
  ]).run();
  t.db.insert(artikel).values([
    { id: "art-1", name: "Mullbinde 8 cm", einheit: "Stk.", fach: "A-01", mindestbestand: 5, aktiv: true, createdAt: JETZT },
    { id: "art-2", name: "Rettungsdecke", einheit: "Stk.", fach: "A-02", mindestbestand: 0, aktiv: true, createdAt: JETZT },
    { id: "art-3", name: "Schere", einheit: "Stk.", fach: "A-03", mindestbestand: 0, aktiv: true, createdAt: JETZT },
    { id: "art-alt", name: "Kältepack", einheit: "Stk.", fach: "A-04", mindestbestand: 0, aktiv: false, createdAt: JETZT },
  ]).run();
  t.db.insert(templatePositionen).values({
    id: "tp-1", templateId: "tpl-1", fachLabel: "2", sort: 1, artikelId: "art-2", soll: 4,
  }).run();
});

afterEach(() => {
  t.schliessen();
  vi.clearAllMocks();
});

describe("zaehlzettelSpeichern", () => {
  it("setzt ein Soll und markiert eine Vorlagen-Position als überschrieben", async () => {
    position("p-1", { soll: 6 });
    position("p-2", { artikelId: "art-2", fachLabel: "2", soll: 4, templatePositionId: "tp-1" });

    const r = await zaehlzettelSpeichern({
      fahrzeugId: "fz-1",
      aenderungen: [
        { art: "soll", sollPositionId: "p-1", soll: 8 },
        { art: "soll", sollPositionId: "p-2", soll: 3 },
      ],
    }, t.db);

    expect(r).toEqual({ ok: true, wert: { geaendert: 2 } });
    expect(zeile("p-1")).toMatchObject({ soll: 8, ueberschrieben: false });
    expect(zeile("p-2")).toMatchObject({ soll: 3, ueberschrieben: true });
    expect(revalidiert).toEqual(expect.arrayContaining([
      "/m/lagerbuch/verwaltung/zaehlung", "/m/lagerbuch/verwaltung/fahrzeuge",
    ]));
  });

  it("streicht eine Vorlagen-Position als Grabstein, eine eigene hart, und räumt den Verfall weg", async () => {
    position("p-1");
    position("p-2", { artikelId: "art-2", fachLabel: "2", templatePositionId: "tp-1" });
    t.db.insert(lagerortVerfall).values({
      id: "v-1", lagerortId: "fz-1", artikelId: "art-1", verfall: "2027-03",
      erfasstAt: JETZT, quelleTyp: "oidc", quelleId: "u-admin",
    }).run();

    const r = await zaehlzettelSpeichern({
      fahrzeugId: "fz-1",
      aenderungen: [{ art: "streichen", sollPositionId: "p-1" }, { art: "streichen", sollPositionId: "p-2" }],
    }, t.db);

    expect(r.ok).toBe(true);
    expect(zeile("p-1")).toBeUndefined();
    expect(zeile("p-2")).toMatchObject({ entfernt: true });
    expect(t.db.select().from(lagerortVerfall).all()).toEqual([]);
  });

  it("nimmt einen Artikel in ein Fach auf und setzt beim zweiten Versuch nur das Soll", async () => {
    const eingabe = { fahrzeugId: "fz-1", aenderungen: [{ art: "aufnehmen", artikelId: "art-3", fachLabel: "5", soll: 1 }] };
    expect((await zaehlzettelSpeichern(eingabe, t.db)).ok).toBe(true);
    expect((await zaehlzettelSpeichern(eingabe, t.db)).ok).toBe(true);

    expect(aufDerEinheit()).toEqual([expect.objectContaining({ artikelId: "art-3", fachLabel: "5", soll: 1 })]);
  });

  it("belebt den Grabstein einer Vorlage, statt eine zweite Zeile anzulegen", async () => {
    position("p-2", { artikelId: "art-2", fachLabel: "2", templatePositionId: "tp-1", entfernt: true });

    await zaehlzettelSpeichern({
      fahrzeugId: "fz-1", aenderungen: [{ art: "aufnehmen", artikelId: "art-2", fachLabel: "2", soll: 5 }],
    }, t.db);

    expect(aufDerEinheit()).toEqual([expect.objectContaining({ id: "p-2", soll: 5, ueberschrieben: true, entfernt: false })]);
  });

  it("legt einen neuen Artikel ohne Lagerfach an und stellt ihn auf die Einheit", async () => {
    const r = await zaehlzettelSpeichern({
      fahrzeugId: "fz-1",
      aenderungen: [{ art: "anlegen", name: " Wärmepack ", einheit: "Stk.", kategorie: " Wärme ", fachLabel: "3", soll: 2 }],
    }, t.db);

    expect(r.ok).toBe(true);
    const neu = t.db.select().from(artikel).all().find((a) => a.name === "Wärmepack");
    expect(neu).toMatchObject({ einheit: "Stk.", kategorie: "Wärme", fach: "", mindestbestand: 0, aktiv: true });
    expect(aufDerEinheit()).toEqual([expect.objectContaining({ artikelId: neu!.id, fachLabel: "3", soll: 2 })]);
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/artikel");
  });

  it("nimmt einen gleichnamigen Artikel statt einer Dublette und weckt einen stillgelegten auf", async () => {
    await zaehlzettelSpeichern({
      fahrzeugId: "fz-1",
      aenderungen: [
        { art: "anlegen", name: "schere", einheit: "Stk.", kategorie: null, fachLabel: "3", soll: 1 },
        { art: "anlegen", name: "Kältepack", einheit: "Stk.", kategorie: null, fachLabel: "3", soll: 2 },
      ],
    }, t.db);

    expect(t.db.select().from(artikel).all()).toHaveLength(4);
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-alt")).get()).toMatchObject({ aktiv: true });
    expect(aufDerEinheit().map((p) => p.artikelId).sort()).toEqual(["art-3", "art-alt"]);
  });

  it("lehnt alles ab, wenn eine Position zu einer anderen Einheit gehört", async () => {
    position("p-1", { soll: 6 });
    position("p-x", { fahrzeugId: "fz-2" });

    const r = await zaehlzettelSpeichern({
      fahrzeugId: "fz-1",
      aenderungen: [{ art: "soll", sollPositionId: "p-1", soll: 9 }, { art: "streichen", sollPositionId: "p-x" }],
    }, t.db);

    expect(r).toEqual({ ok: false, fehler: "Das Soll hat sich inzwischen geändert. Lade die Seite neu." });
    expect(zeile("p-1")).toMatchObject({ soll: 6 });
    expect(zeile("p-x")).toBeDefined();
  });

  it("lehnt einen stillgelegten Artikel und eine stillgelegte Einheit ab", async () => {
    expect(await zaehlzettelSpeichern({
      fahrzeugId: "fz-1", aenderungen: [{ art: "aufnehmen", artikelId: "art-alt", fachLabel: "1", soll: 1 }],
    }, t.db)).toMatchObject({ ok: false });
    expect(await zaehlzettelSpeichern({
      fahrzeugId: "fz-alt", aenderungen: [{ art: "aufnehmen", artikelId: "art-1", fachLabel: "1", soll: 1 }],
    }, t.db)).toEqual({ ok: false, fehler: "Diese Einheit gibt es nicht mehr." });
    expect(aufDerEinheit()).toEqual([]);
  });

  it("weist ein Soll unter 1 und ein leeres Fach ab", async () => {
    position("p-1");
    expect(await zaehlzettelSpeichern({
      fahrzeugId: "fz-1", aenderungen: [{ art: "soll", sollPositionId: "p-1", soll: 0 }],
    }, t.db)).toMatchObject({ ok: false });
    expect(await zaehlzettelSpeichern({
      fahrzeugId: "fz-1", aenderungen: [{ art: "aufnehmen", artikelId: "art-3", fachLabel: " ", soll: 1 }],
    }, t.db)).toMatchObject({ ok: false });
    expect(zeile("p-1")).toMatchObject({ soll: 2 });
  });

  it("prüft die Verwaltungsrechte vor allem anderen", async () => {
    adminRiegel.mockRejectedValue(new Error("kein Zugang"));
    await expect(zaehlzettelSpeichern({ fahrzeugId: "fz-1", aenderungen: [] }, t.db)).rejects.toThrow("kein Zugang");
  });
});
