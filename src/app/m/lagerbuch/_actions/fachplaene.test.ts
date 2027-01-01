import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import {
  artikel, bzGeraete, fachplaene, faecher, fahrzeugTemplates, geraete, lagerorte, o2Flaschen, plomben,
  sollPositionen, templatePositionen,
} from "../_db/schema";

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
vi.mock("../_lib/stammTypen", () => ({ stammTypen: () => new Map() }));
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test - jeder Aufruf uebergibt t.db"); },
}));

import {
  eigenenFachplanAnlegen, fachLoeschen, fachplanAnlegen, fachplanLoeschen, fachplanUmbenennen, fachplanZuweisen, fachSpeichern,
  faecherOrdnen, grundrissSpeichern,
} from "./fachplaene";

const JETZT = new Date("2026-12-06T10:00:00Z");
const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };

let t: TestDb;

beforeEach(() => {
  revalidiert.length = 0;
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-fachplaene-");
});
afterEach(() => {
  t.schliessen();
  vi.clearAllMocks();
});

function wertVon<T>(erg: { ok: boolean }): T {
  expect(erg).toMatchObject({ ok: true });
  return (erg as { ok: true; wert: T }).wert;
}

function einheit(id: string, extra: Partial<typeof lagerorte.$inferInsert> = {}) {
  t.db.insert(lagerorte).values({ id, name: id, typ: "fahrzeug", aktiv: true, ...extra }).run();
  return id;
}

async function plan(name = "RTW") {
  return wertVon<{ id: string }>(await fachplanAnlegen({ name }, t.db)).id;
}

describe("Bauform und Riegel", () => {
  it("exportiert genau die neun bewachten Actions", async () => {
    const mod = await import("./fachplaene");
    expect(Object.keys(mod).sort()).toEqual([
      "eigenenFachplanAnlegen", "fachLoeschen", "fachSpeichern", "fachplanAnlegen", "fachplanLoeschen", "fachplanUmbenennen",
      "fachplanZuweisen", "faecherOrdnen", "grundrissSpeichern",
    ]);
  });

  it("ruft den Admin-Riegel vor der Validierung auf", async () => {
    const fehler = new Error("Riegel");
    adminRiegel.mockRejectedValueOnce(fehler);
    await expect(fachplanAnlegen({}, t.db)).rejects.toBe(fehler);
    expect(t.db.select().from(fachplaene).all()).toEqual([]);
  });
});

describe("Fachplan", () => {
  it("legt an, benennt um und meldet einen doppelten Namen am Feld", async () => {
    const id = await plan("RTW");
    await plan("KTW");
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/fachplaene");

    const doppelt = await fachplanAnlegen({ name: " rtw " }, t.db);
    expect(doppelt).toMatchObject({ ok: false, feldFehler: { name: "Diesen Namen gibt es schon. Wähl einen anderen." } });

    expect(await fachplanUmbenennen({ id, name: "KTW" }, t.db)).toMatchObject({ ok: false });
    expect(await fachplanUmbenennen({ id, name: "RTW 2026" }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(fachplaene).where(eq(fachplaene.id, id)).get()?.name).toBe("RTW 2026");
  });

  it("löscht nur, solange keine Einheit ihn nutzt — dann samt Fächern", async () => {
    const id = await plan();
    await fachSpeichern({ fachplanId: id, name: "G1", seite: "links", reihenfolge: 1 }, t.db);
    einheit("rtw-1", { fachplanId: id });

    const genutzt = await fachplanLoeschen({ id }, t.db);
    expect(genutzt).toMatchObject({ ok: false, fehler: "Noch 1 Einheit nutzt diesen Fachplan." });

    t.db.update(lagerorte).set({ fachplanId: null }).run();
    expect(await fachplanLoeschen({ id }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(faecher).all()).toEqual([]);
    expect(t.db.select().from(fachplaene).all()).toEqual([]);
  });
});

describe("Fächer", () => {
  it("prüft Seite und Reihenfolge und lehnt ein Fach doppelt im Plan ab", async () => {
    const id = await plan();
    const falsch = await fachSpeichern({ fachplanId: id, name: "G1", seite: "oben", reihenfolge: 0 }, t.db);
    expect(falsch).toMatchObject({ ok: false });
    expect(Object.keys((falsch as { feldFehler: object }).feldFehler).sort()).toEqual(["reihenfolge", "seite"]);

    wertVon(await fachSpeichern({ fachplanId: id, name: "G1", seite: "links", reihenfolge: 1 }, t.db));
    const doppelt = await fachSpeichern({ fachplanId: id, name: "g1 ", seite: "rechts", reihenfolge: 1 }, t.db);
    expect(doppelt).toMatchObject({ ok: false, feldFehler: { name: "Dieses Fach gibt es in diesem Plan schon." } });

    // In einem anderen Plan darf es dasselbe Fach geben.
    const ktw = await plan("KTW");
    wertVon(await fachSpeichern({ fachplanId: ktw, name: "G1", seite: "links", reihenfolge: 1 }, t.db));
  });

  it("zieht beim Umbenennen die Labels der Einheiten auf dem Plan und ihrer Vorlage nach", async () => {
    const planId = await plan();
    const andererPlan = await plan("KTW");
    const fachId = wertVon<{ id: string }>(
      await fachSpeichern({ fachplanId: planId, name: "G1", seite: "links", reihenfolge: 1 }, t.db),
    ).id;
    t.db.insert(fahrzeugTemplates).values({ id: "tpl", name: "RTW", aktiv: true, createdAt: JETZT }).run();
    t.db.insert(artikel).values({ id: "art", name: "Mullbinde", einheit: "Stk", fach: "A", createdAt: JETZT }).run();
    t.db.insert(templatePositionen).values({ id: "tp", templateId: "tpl", fachLabel: "g1", artikelId: "art", soll: 1 }).run();
    einheit("rtw-1", { fachplanId: planId, templateId: "tpl" });
    einheit("ktw-1", { fachplanId: andererPlan });
    for (const fz of ["rtw-1", "ktw-1"]) {
      t.db.insert(sollPositionen).values({ id: `sp-${fz}`, fahrzeugId: fz, fachLabel: "G1", artikelId: "art", soll: 1 }).run();
      t.db.insert(plomben).values({ id: `pl-${fz}`, lagerortId: fz, bezeichnung: "G1", fachLabel: "G1", createdAt: JETZT }).run();
      t.db.insert(bzGeraete).values({ id: `bz-${fz}`, name: "BZ", lagerortId: fz, fachLabel: "G1", createdAt: JETZT }).run();
      t.db.insert(geraete).values({ id: `g-${fz}`, typ: "objekt", name: "AED", lagerortId: fz, fachLabel: "G1", createdAt: JETZT }).run();
      t.db.insert(o2Flaschen).values({ id: `o-${fz}`, name: "O2", lagerortId: fz, fachLabel: "G1", createdAt: JETZT }).run();
    }
    t.db.insert(sollPositionen).values({ id: "sp-anders", fahrzeugId: "rtw-1", fachLabel: "G2", artikelId: "art", soll: 1 }).run();
    revalidiert.length = 0;

    expect(await fachSpeichern(
      { fachplanId: planId, id: fachId, name: "Geräteraum 1", seite: "links", reihenfolge: 1 }, t.db,
    )).toMatchObject({ ok: true });

    const label = <T extends { id: string; fachLabel: string | null }>(zeilen: T[]) =>
      Object.fromEntries(zeilen.map((z) => [z.id, z.fachLabel]));
    expect(label(t.db.select().from(sollPositionen).all())).toEqual({
      "sp-rtw-1": "Geräteraum 1", "sp-ktw-1": "G1", "sp-anders": "G2",
    });
    expect(label(t.db.select().from(plomben).all())).toEqual({ "pl-rtw-1": "Geräteraum 1", "pl-ktw-1": "G1" });
    expect(label(t.db.select().from(bzGeraete).all())).toEqual({ "bz-rtw-1": "Geräteraum 1", "bz-ktw-1": "G1" });
    expect(label(t.db.select().from(geraete).all())).toEqual({ "g-rtw-1": "Geräteraum 1", "g-ktw-1": "G1" });
    expect(label(t.db.select().from(o2Flaschen).all())).toEqual({ "o-rtw-1": "Geräteraum 1", "o-ktw-1": "G1" });
    expect(label(t.db.select().from(templatePositionen).all())).toEqual({ tp: "Geräteraum 1" });
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/fahrzeuge/rtw-1");
  });

  it("ändert ohne neuen Namen nur die Lage, kein Label", async () => {
    const planId = await plan();
    const fachId = wertVon<{ id: string }>(
      await fachSpeichern({ fachplanId: planId, name: "G1", seite: "links", reihenfolge: 1 }, t.db),
    ).id;
    expect(await fachSpeichern(
      { fachplanId: planId, id: fachId, name: "G1", seite: "rechts", reihenfolge: "3" }, t.db,
    )).toMatchObject({ ok: true });
    expect(t.db.select().from(faecher).get()).toMatchObject({ seite: "rechts", reihenfolge: 3 });
  });

  it("findet ein Fach eines fremden Plans nicht", async () => {
    const a = await plan("A");
    const b = await plan("B");
    const fachId = wertVon<{ id: string }>(
      await fachSpeichern({ fachplanId: a, name: "G1", seite: "links", reihenfolge: 1 }, t.db),
    ).id;
    expect(await fachSpeichern({ fachplanId: b, id: fachId, name: "X", seite: "links", reihenfolge: 1 }, t.db))
      .toEqual({ ok: false, fehler: "Dieses Fach gibt es nicht mehr. Lade die Seite neu." });
  });

  it("Löschen lässt die Labels stehen", async () => {
    const planId = await plan();
    const fachId = wertVon<{ id: string }>(
      await fachSpeichern({ fachplanId: planId, name: "G1", seite: "links", reihenfolge: 1 }, t.db),
    ).id;
    einheit("rtw-1", { fachplanId: planId });
    t.db.insert(geraete).values({ id: "g", typ: "objekt", name: "AED", lagerortId: "rtw-1", fachLabel: "G1", createdAt: JETZT }).run();
    expect(await fachLoeschen({ id: fachId }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(faecher).all()).toEqual([]);
    expect(t.db.select().from(geraete).get()?.fachLabel).toBe("G1");
  });
});

describe("Zuweisung", () => {
  it("setzt und nimmt den Plan einer Einheit", async () => {
    const planId = await plan();
    einheit("rtw-1");
    expect(await fachplanZuweisen({ einheitId: "rtw-1", fachplanId: planId }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "rtw-1")).get()?.fachplanId).toBe(planId);
    expect(await fachplanZuweisen({ einheitId: "rtw-1", fachplanId: null }, t.db)).toEqual({ ok: true });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "rtw-1")).get()?.fachplanId).toBeNull();
  });

  it("weist einen fehlenden Plan und einen Nicht-Fahrzeug-Ort zurück", async () => {
    einheit("rtw-1");
    expect(await fachplanZuweisen({ einheitId: "rtw-1", fachplanId: "fehlt" }, t.db))
      .toEqual({ ok: false, fehler: "Diesen Fachplan gibt es nicht mehr. Lade die Seite neu." });
    const planId = await plan();
    expect(await fachplanZuweisen({ einheitId: "handlager", fachplanId: planId }, t.db))
      .toEqual({ ok: false, fehler: "Diese Einheit gibt es nicht mehr. Lade die Seite neu." });
  });
});

describe("Freie Fachfolge (IDA-476)", () => {
  const folge = (planId: string) => t.db.select().from(faecher).where(eq(faecher.fachplanId, planId))
    .orderBy(asc(faecher.schritt)).all().map((f) => f.name);

  it("stellt ein neues Fach ans Ende des Laufwegs, egal auf welcher Seite", async () => {
    const id = await plan();
    wertVon(await fachSpeichern({ fachplanId: id, name: "Tragbar", seite: "tragbar", reihenfolge: 1 }, t.db));
    wertVon(await fachSpeichern({ fachplanId: id, name: "Links", seite: "links", reihenfolge: 1 }, t.db));
    expect(folge(id)).toEqual(["Tragbar", "Links"]);
  });

  it("ordnet den ganzen Plan und lässt Seite und Reihenfolge stehen", async () => {
    const id = await plan();
    const einheitId = einheit("rtw-1", { fachplanId: id });
    const a = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "A", seite: "links", reihenfolge: 1 }, t.db)).id;
    const b = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "B", seite: "heck", reihenfolge: 1 }, t.db)).id;
    const c = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "C", seite: "rechts", reihenfolge: 3 }, t.db)).id;
    revalidiert.length = 0;

    expect(await faecherOrdnen({ fachplanId: id, ids: [c, a, b] }, t.db)).toEqual({ ok: true });

    expect(folge(id)).toEqual(["C", "A", "B"]);
    expect(t.db.select().from(faecher).where(eq(faecher.id, c)).get()).toMatchObject({ seite: "rechts", reihenfolge: 3, schritt: 1 });
    expect(revalidiert).toContain(`/m/lagerbuch/verwaltung/fahrzeuge/${einheitId}`);
  });

  it("lehnt eine unvollständige Liste ab", async () => {
    const id = await plan();
    const a = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "A", seite: "links", reihenfolge: 1 }, t.db)).id;
    wertVon(await fachSpeichern({ fachplanId: id, name: "B", seite: "links", reihenfolge: 2 }, t.db));
    expect(await faecherOrdnen({ fachplanId: id, ids: [a] }, t.db))
      .toEqual({ ok: false, fehler: "Die Liste hat sich inzwischen geändert. Lade die Seite neu." });
    expect(folge(id)).toEqual(["A", "B"]);
  });
});

describe("Lagekarte frei gezogen (IDA-484)", () => {
  it("speichert Umriss und Kästen, klemmt sie aufs Raster und lehnt fremde Fächer ab", async () => {
    const id = await plan();
    const einheitId = einheit("rtw-1", { fachplanId: id });
    const a = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "A", seite: "links", reihenfolge: 1 }, t.db)).id;
    const b = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "B", seite: "heck", reihenfolge: 1 }, t.db)).id;
    revalidiert.length = 0;

    expect(await grundrissSpeichern({
      fachplanId: id, umriss: "anhaenger",
      kaesten: [{ id: a, x: 4, y: 3, breite: 5, hoehe: 2 }, { id: b, x: 28, y: -2, breite: 9, hoehe: 0 }],
    }, t.db)).toEqual({ ok: true });

    expect(t.db.select({ u: fachplaene.umriss }).from(fachplaene).where(eq(fachplaene.id, id)).get()?.u).toBe("anhaenger");
    const kasten = (fid: string) => t.db.select({ x: faecher.x, y: faecher.y, breite: faecher.breite, hoehe: faecher.hoehe })
      .from(faecher).where(eq(faecher.id, fid)).get();
    expect(kasten(a)).toEqual({ x: 4, y: 3, breite: 5, hoehe: 2 });
    expect(kasten(b)).toEqual({ x: 21, y: 0, breite: 9, hoehe: 1 });
    expect(revalidiert).toContain(`/m/lagerbuch/verwaltung/fahrzeuge/${einheitId}`);

    const anderer = await plan("KTW");
    const fremd = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: anderer, name: "X", seite: "innen", reihenfolge: 1 }, t.db)).id;
    expect(await grundrissSpeichern({ fachplanId: id, umriss: "lang", kaesten: [{ id: fremd, x: 0, y: 0, breite: 1, hoehe: 1 }] }, t.db))
      .toEqual({ ok: false, fehler: "Die Liste hat sich inzwischen geändert. Lade die Seite neu." });
    expect(await grundrissSpeichern({ fachplanId: id, umriss: "rund", kaesten: [] }, t.db)).toMatchObject({ ok: false });
  });

  it("eine neue Seite nimmt den gezogenen Kasten weg, ein neuer Name nicht", async () => {
    const id = await plan();
    const a = wertVon<{ id: string }>(await fachSpeichern({ fachplanId: id, name: "A", seite: "links", reihenfolge: 1 }, t.db)).id;
    await grundrissSpeichern({ fachplanId: id, umriss: "lang", kaesten: [{ id: a, x: 4, y: 3, breite: 5, hoehe: 2 }] }, t.db);
    const x = () => t.db.select({ x: faecher.x }).from(faecher).where(eq(faecher.id, a)).get()?.x;

    wertVon(await fachSpeichern({ fachplanId: id, id: a, name: "A neu", seite: "links", reihenfolge: 1 }, t.db));
    expect(x()).toBe(4);
    wertVon(await fachSpeichern({ fachplanId: id, id: a, name: "A neu", seite: "rechts", reihenfolge: 1 }, t.db));
    expect(x()).toBeNull();
  });
});

describe("eigener Fachplan je Einheit (IDA-484)", () => {
  async function gemeinsamerPlan() {
    const id = await plan("RTW");
    await fachSpeichern({ fachplanId: id, name: "Fach 1", seite: "links", reihenfolge: 1 }, t.db);
    await fachSpeichern({ fachplanId: id, name: "Fach 2", seite: "rechts", reihenfolge: 1 }, t.db);
    return id;
  }

  it("kopiert den zugewiesenen Plan, weist den eigenen zu und hält ihn aus der Liste anderer", async () => {
    const gemeinsam = await gemeinsamerPlan();
    einheit("RTW 1", { fachplanId: gemeinsam });
    einheit("RTW 2", { fachplanId: gemeinsam });
    const [f1] = t.db.select({ id: faecher.id }).from(faecher).where(eq(faecher.fachplanId, gemeinsam)).orderBy(asc(faecher.schritt)).all();
    await grundrissSpeichern({ fachplanId: gemeinsam, umriss: "kurz", kaesten: [{ id: f1.id, x: 6, y: 2, breite: 4, hoehe: 3 }] }, t.db);
    const { id } = wertVon<{ id: string }>(await eigenenFachplanAnlegen({ einheitId: "RTW 1", art: "kopie" }, t.db));

    const eigener = t.db.select().from(fachplaene).where(eq(fachplaene.id, id)).get();
    expect(eigener).toMatchObject({ name: "RTW 1", einheitId: "RTW 1", umriss: "kurz" });
    // Die gezogene Lagekarte kommt mit.
    expect(t.db.select({ x: faecher.x, breite: faecher.breite }).from(faecher)
      .where(eq(faecher.fachplanId, id)).orderBy(asc(faecher.schritt)).all()).toEqual([
      { x: 6, breite: 4 }, { x: null, breite: null },
    ]);
    expect(t.db.select({ name: faecher.name, seite: faecher.seite, schritt: faecher.schritt }).from(faecher)
      .where(eq(faecher.fachplanId, id)).orderBy(asc(faecher.schritt)).all()).toEqual([
      { name: "Fach 1", seite: "links", schritt: 1 },
      { name: "Fach 2", seite: "rechts", schritt: 2 },
    ]);
    expect(t.db.select({ p: lagerorte.fachplanId }).from(lagerorte).where(eq(lagerorte.id, "RTW 1")).get()?.p).toBe(id);
    // Der gemeinsame Plan bleibt unberührt.
    expect(t.db.select().from(faecher).where(eq(faecher.fachplanId, gemeinsam)).all()).toHaveLength(2);

    expect(await fachplanZuweisen({ einheitId: "RTW 2", fachplanId: id }, t.db))
      .toEqual({ ok: false, fehler: "Dieser Fachplan gehört zu einer anderen Einheit." });
    expect(await eigenenFachplanAnlegen({ einheitId: "RTW 1", art: "leer" }, t.db))
      .toEqual({ ok: false, fehler: "Diese Einheit hat schon einen eigenen Fachplan." });
  });

  it("legt aus den Fächern der Einheit an, wenn es keinen gemeinsamen Plan gibt", async () => {
    einheit("KTW 1");
    t.db.insert(artikel).values({ id: "art", name: "Mullbinde", einheit: "Stk", fach: "A", createdAt: JETZT }).run();
    t.db.insert(sollPositionen).values([
      { id: "s1", fahrzeugId: "KTW 1", artikelId: "art", fachLabel: "Notfallrucksack", soll: 1 },
      { id: "s2", fahrzeugId: "KTW 1", artikelId: "art", fachLabel: "Fach 3", soll: 1 },
    ]).run();
    expect(await eigenenFachplanAnlegen({ einheitId: "KTW 1", art: "kopie" }, t.db))
      .toEqual({ ok: false, fehler: "Diesen Vorschlag gibt es für diese Einheit nicht." });
    const { id } = wertVon<{ id: string }>(await eigenenFachplanAnlegen({ einheitId: "KTW 1", art: "faecher" }, t.db));
    expect(t.db.select({ name: faecher.name, seite: faecher.seite }).from(faecher)
      .where(eq(faecher.fachplanId, id)).orderBy(asc(faecher.schritt)).all()).toEqual([
      { name: "Fach 3", seite: "innen" },
      { name: "Notfallrucksack", seite: "tragbar" },
    ]);
  });

  it("Löschen des eigenen Plans nimmt ihn der Einheit weg", async () => {
    einheit("RTW 3");
    const { id } = wertVon<{ id: string }>(await eigenenFachplanAnlegen({ einheitId: "RTW 3", art: "leer" }, t.db));
    expect(await fachplanLoeschen({ id }, t.db)).toEqual({ ok: true });
    expect(t.db.select({ p: lagerorte.fachplanId }).from(lagerorte).where(eq(lagerorte.id, "RTW 3")).get()?.p).toBeNull();
    expect(t.db.select().from(fachplaene).all()).toHaveLength(0);
  });
});
