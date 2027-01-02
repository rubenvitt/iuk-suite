import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import {
  artikel, fachplaene, fachVerfall, faecher, fahrzeugTemplates, geraete, lagerorte, lagerortVerfall, o2Flaschen, plomben, sollPositionen, templatePositionen,
} from "../_db/schema";

const { adminRiegel, abgleich } = vi.hoisted(() => ({ adminRiegel: vi.fn<() => Promise<unknown>>(), abgleich: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: () => adminRiegel() }));
vi.mock("@/app/m/wartung/_lib/lagerbuchLauf", () => ({ lagerbuchAbgleichen: () => abgleich() }));
vi.mock("../_db/client", () => ({ getDb: () => { throw new Error("getDb() im Test"); } }));

import type { FachpflegeErgebnis, Tat, Ziel } from "../_lib/fachpflege";
import { abweichungen, fachBlatt } from "../_lib/lesepfade/fachblatt";
import { fachpflege, fachpflegeRueckgaengig } from "./faecher";

const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };
const JETZT = new Date("2027-01-01T10:00:00Z");
let t: TestDb;

beforeEach(() => {
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-faecher-");
  for (const [id, name] of [["a1", "Mullbinde"], ["a2", "Pflaster"], ["a3", "Schere"]] as const) {
    t.db.insert(artikel).values({ id, name, einheit: "Stk.", fach: "A1", createdAt: JETZT }).run();
  }
  t.db.insert(fahrzeugTemplates).values({ id: "v", name: "RTW", createdAt: JETZT }).run();
  for (const id of ["r1", "r2", "r3"]) {
    t.db.insert(lagerorte).values({ id, name: id.toUpperCase(), typ: "fahrzeug", aktiv: true, templateId: "v" }).run();
  }
  for (const [id, fach, artikelId, soll] of [["t1", "Schrank", "a1", 4], ["t2", "Schrank", "a2", 2]] as const) {
    t.db.insert(templatePositionen).values({ id, templateId: "v", fachLabel: fach, artikelId, soll, sort: Number(id[1]) }).run();
    for (const r of ["r1", "r2", "r3"]) {
      t.db.insert(sollPositionen).values({ id: `${r}-${id}`, fahrzeugId: r, fachLabel: fach, artikelId, soll, sort: Number(id[1]), templatePositionId: id }).run();
    }
  }
});
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

const R1: Ziel = { art: "einheit", id: "r1" };
const V: Ziel = { art: "vorlage", id: "v" };
async function geht(ziel: Ziel, tat: Tat, nach?: string): Promise<FachpflegeErgebnis> {
  const erg = await fachpflege({ ziel, tat, nach }, t.db);
  expect(erg).toMatchObject({ ok: true });
  return (erg as { ok: true; wert: FachpflegeErgebnis }).wert;
}
async function gehtNicht(ziel: Ziel, tat: Tat): Promise<string> {
  const erg = await fachpflege({ ziel, tat }, t.db);
  expect(erg.ok).toBe(false);
  return (erg as { fehler: string }).fehler;
}
const zurueck = async (w: FachpflegeErgebnis) => expect(await fachpflegeRueckgaengig(w.zurueck, t.db)).toMatchObject({ ok: true });
const soll = (r: string) => t.db.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, r)).all();
const tps = () => t.db.select().from(templatePositionen).all();
/** Alles, was die Fachpflege schreibt; gleicher Abdruck heißt: nichts geblieben. */
const abdruck = () => JSON.stringify([soll("r1"), soll("r2"), soll("r3"), tps(), t.db.select().from(faecher).all(), t.db.select().from(fachplaene).all(),
  t.db.select().from(lagerorte).all(), t.db.select().from(geraete).all(), t.db.select().from(plomben).all(), t.db.select().from(artikel).all(), t.db.select().from(fahrzeugTemplates).all()]);
const blattFaecher = (z: Ziel) => fachBlatt(t.db, z, JETZT)!.faecher.map((f) => f.name);

describe("Riegel", () => {
  it("prüft vor allem anderen und weist fremde Eingaben ab", async () => {
    adminRiegel.mockRejectedValueOnce(new Error("kein Zugang"));
    await expect(fachpflege({ ziel: R1, tat: { art: "fach-neu" } }, t.db)).rejects.toThrow("kein Zugang");
    adminRiegel.mockRejectedValueOnce(new Error("kein Zugang"));
    await expect(fachpflegeRueckgaengig("x", t.db)).rejects.toThrow("kein Zugang");
    expect(await fachpflege({ ziel: R1, tat: { art: "gibt-es-nicht" } }, t.db)).toMatchObject({ ok: false });
  });
  it("ändert keine Zeile einer anderen Einheit", async () => {
    const vorher = abdruck();
    await gehtNicht(R1, { art: "soll", id: "r2-t1", soll: 9 });
    await gehtNicht(R1, { art: "streichen", id: "r2-t1" });
    await gehtNicht(R1, { art: "legen", dinge: [{ art: "soll", id: "r2-t1" }], fach: "Schrank" });
    await gehtNicht(V, { art: "angleichen" });
    expect(abdruck()).toBe(vorher);
  });
});

describe("Soll", () => {
  it("gilt nur hier, bis jemand „für alle“ wählt; Rückgängig nimmt beides zurück", async () => {
    const vorher = abdruck();
    const w = await geht(R1, { art: "soll", id: "r1-t1", soll: 6 });
    expect(w.fuerAlle).toEqual(["r1-t1"]);
    expect(soll("r2")[0]!.soll).toBe(4);
    expect(abweichungen(t.db, "r1")).toEqual([{ templatePositionId: "t1", name: "Mullbinde", hier: "6", vorlage: "4", bewusst: true }]);
    await geht({ art: "einheit", id: "r3" }, { art: "soll", id: "r3-t1", soll: 1 });
    const alle = await geht(R1, { art: "fuer-alle", ids: w.fuerAlle }, w.zurueck!);
    expect(soll("r2")[0]!.soll).toBe(6);
    expect(soll("r3")[0]!.soll, "eine bewusste Abweichung bleibt").toBe(1);
    expect(tps()[0]!.soll).toBe(6);
    expect(abweichungen(t.db, "r1")).toEqual([]);
    await zurueck(alle);
    await geht({ art: "einheit", id: "r3" }, { art: "angleichen" });
    expect(abdruck()).toBe(vorher);
  });
  it("folgt der Vorlage wieder, wenn der alte Wert zurückkommt", async () => {
    await geht(R1, { art: "soll", id: "r1-t1", soll: 6 });
    const w = await geht(R1, { art: "soll", id: "r1-t1", soll: 4 });
    expect(w.fuerAlle).toEqual([]);
    expect(soll("r1")[0]!.ueberschrieben).toBe(false);
  });
  it("legt dazu, streicht und holt zurück", async () => {
    const dazu = await geht(R1, { art: "dazu", fach: "schrank", artikelId: "a3" });
    expect(await gehtNicht(R1, { art: "dazu", fach: "Schrank", artikelId: "a3" })).toBe("Schere liegt schon in „Schrank“.");
    await geht(R1, { art: "fuer-alle", ids: dazu.fuerAlle }, dazu.zurueck!);
    expect(soll("r2").map((z) => z.artikelId)).toEqual(["a1", "a2", "a3"]);
    const weg = await geht(R1, { art: "streichen", id: "r1-t1" });
    expect(weg.fuerAlle).toEqual(["r1-t1"]);
    const blatt = fachBlatt(t.db, R1, JETZT)!;
    expect(blatt.gestrichen).toMatchObject([{ templatePositionId: "t1", name: "Mullbinde", soll: "4" }]);
    await geht(R1, { art: "angleichen", templatePositionId: "t1" });
    expect(fachBlatt(t.db, R1, JETZT)!.gestrichen).toEqual([]);
    const nochmal = await geht(R1, { art: "streichen", id: "r1-t1" });
    await geht(R1, { art: "fuer-alle", ids: nochmal.fuerAlle }, nochmal.zurueck!);
    expect(tps().map((p) => p.artikelId)).toEqual(["a2", "a3"]);
    expect(soll("r2").map((z) => z.artikelId)).toEqual(["a2", "a3"]);
  });
  it("legt einen neuen Artikel an, einen vorhandenen nicht doppelt", async () => {
    const w = await geht(R1, { art: "dazu-neu", fach: "Schrank", name: "Dreieckstuch" });
    await geht({ art: "einheit", id: "r2" }, { art: "dazu-neu", fach: "Schrank", name: "dreieckstuch" });
    expect(t.db.select().from(artikel).all().filter((a) => /dreieck/i.test(a.name))).toHaveLength(1);
    expect(await fachpflegeRueckgaengig(w.zurueck, t.db), "der Artikel wird inzwischen woanders gebraucht").toMatchObject({ ok: false });
  });
});

describe("Fächer", () => {
  it("entstehen ohne Umweg: der Plan kommt aus dem Inhalt, und Rückgängig lässt nichts zurück", async () => {
    const vorher = abdruck();
    const w = await geht(R1, { art: "fach-neu" });
    expect(w.fach).toBe("Fach 2");
    expect(blattFaecher(R1)).toEqual(["Schrank", "Fach 2"]);
    await zurueck(w);
    expect(abdruck()).toBe(vorher);
  });
  it("an der Vorlage gelten für ihre Einheiten ohne eigenen Plan", async () => {
    await geht(V, { art: "fach-neu" });
    expect(blattFaecher(R1)).toEqual(["Schrank", "Fach 2"]);
    expect(fachBlatt(t.db, R1, JETZT)!.auchAuf).toEqual(["R2", "R3"]);
    await geht(R1, { art: "fach-name", fach: "Schrank", name: "Oberschrank" });
    expect(soll("r3").map((z) => z.fachLabel)).toEqual(["Oberschrank", "Oberschrank"]);
    expect(tps().map((p) => p.fachLabel)).toEqual(["Oberschrank", "Oberschrank"]);
  });
  it("„nur hier“ trennt die Einheit vom gemeinsamen Plan; die Vorlage behält ihre Namen", async () => {
    await geht(V, { art: "fach-neu" });
    await geht(R1, { art: "nur-hier" });
    expect(fachBlatt(t.db, R1, JETZT)!.auchAuf).toEqual([]);
    await geht(R1, { art: "fach-name", fach: "Schrank", name: "Regal" });
    expect(blattFaecher(R1)).toEqual(["Regal", "Fach 2"]);
    expect(blattFaecher({ art: "einheit", id: "r2" })).toEqual(["Schrank", "Fach 2"]);
    expect(tps()[0]!.fachLabel).toBe("Schrank");
    expect(soll("r1").every((z) => z.ueberschrieben)).toBe(true);
  });
  it("löschen geht nur leer; Geräte stehen danach ohne Fach da", async () => {
    await geht(V, { art: "fach-neu" });
    expect(await gehtNicht(R1, { art: "fach-weg", fach: "Schrank" })).toBe("In „Schrank“ liegt noch Material. Verschieb es zuerst.");
    t.db.insert(geraete).values({ id: "g", typ: "medizin", name: "Blutdruckmanschette", lagerortId: "r1", fachLabel: "Fach 2", createdAt: JETZT }).run();
    const w = await geht(R1, { art: "fach-weg", fach: "Fach 2" });
    expect(fachBlatt(t.db, R1, JETZT)!.dinge).toMatchObject([{ name: "Blutdruckmanschette", fach: null }]);
    await zurueck(w);
    expect(fachBlatt(t.db, R1, JETZT)!.dinge).toMatchObject([{ fach: "Fach 2" }]);
  });
  it("ordnen, Kasten, Umriss und Rundgang", async () => {
    await geht(R1, { art: "fach-neu" });
    await geht(R1, { art: "fach-folge", faecher: ["Fach 2", "Schrank"] });
    expect(blattFaecher(R1)).toEqual(["Fach 2", "Schrank"]);
    await geht(R1, { art: "kasten", fach: "Fach 2", kasten: { x: 29, y: 1, breite: 4, hoehe: 3 } });
    expect(fachBlatt(t.db, R1, JETZT)!.faecher[0]!.kasten).toEqual({ x: 26, y: 1, breite: 4, hoehe: 3 });
    await geht(R1, { art: "umriss", umriss: "kurz" });
    expect(fachBlatt(t.db, R1, JETZT)!.umriss).toBe("kurz");
    await geht(R1, { art: "rundgang" });
    expect(await gehtNicht(R1, { art: "fach-folge", faecher: ["Schrank"] })).toContain("Lade die Seite neu");
  });
});

describe("Einsortieren", () => {
  it("legt mehrere Geräte auf einmal, auch von woanders, und gleicht die Wartung ab", async () => {
    t.db.insert(geraete).values({ id: "g", typ: "medizin", name: "Blutdruckmanschette", lagerortId: "r1", createdAt: JETZT }).run();
    t.db.insert(o2Flaschen).values({ id: "o", name: "Flasche", lagerortId: "r2", nennfuelldruckBar: 200, createdAt: JETZT }).run();
    t.db.insert(plomben).values({ id: "p", lagerortId: "r1", bezeichnung: "Koffer", createdAt: JETZT }).run();
    const w = await geht(R1, { art: "legen", fach: "Schrank", dinge: [{ art: "geraet", id: "g" }, { art: "flasche", id: "o" }, { art: "plombe", id: "p" }] });
    const b = fachBlatt(t.db, R1, JETZT)!;
    expect(b.dinge.map((d) => [d.name, d.fach])).toEqual([["Blutdruckmanschette", "Schrank"], ["Flasche", "Schrank"]]);
    expect(b.plomben[0]!.fach).toBe("Schrank");
    expect(abgleich).toHaveBeenCalledTimes(1);
    await zurueck(w);
    expect(fachBlatt(t.db, R1, JETZT)!.dinge).toMatchObject([{ fach: null }]);
  });
  it("Material braucht ein Fach und liegt in einem nicht doppelt", async () => {
    await geht(R1, { art: "fach-neu" });
    expect(await gehtNicht(R1, { art: "legen", fach: null, dinge: [{ art: "soll", id: "r1-t1" }] })).toBe("Material braucht ein Fach.");
    await geht(R1, { art: "legen", fach: "Fach 2", dinge: [{ art: "soll", id: "r1-t1" }] });
    await geht(R1, { art: "dazu", fach: "Schrank", artikelId: "a1" });
    expect(await gehtNicht(R1, { art: "legen", fach: "Schrank", dinge: [{ art: "soll", id: "r1-t1" }] })).toBe("Mullbinde liegt schon in „Schrank“.");
  });
});

describe("Rückgängig", () => {
  it("gilt einmal, nur für dieselbe Person und nicht gegen eine neuere Änderung", async () => {
    const w = await geht(R1, { art: "soll", id: "r1-t1", soll: 6 });
    adminRiegel.mockResolvedValueOnce({ ...VIEWER, sub: "u-andere" });
    expect(await fachpflegeRueckgaengig(w.zurueck, t.db)).toMatchObject({ ok: false });
    await geht(R1, { art: "soll", id: "r1-t1", soll: 7 });
    expect(await fachpflegeRueckgaengig(w.zurueck, t.db)).toMatchObject({ ok: false, fehler: expect.stringContaining("inzwischen") });
    const letzte = await geht(R1, { art: "soll", id: "r1-t1", soll: 8 });
    await zurueck(letzte);
    expect(await fachpflegeRueckgaengig(letzte.zurueck, t.db)).toMatchObject({ ok: false });
  });
});

describe("Einheiten zur Vorlage nehmen", () => {
  it("belädt sie wie die Vorlage; Rückgängig gibt die alte Vorlage zurück", async () => {
    t.db.insert(fahrzeugTemplates).values({ id: "v2", name: "KTW", createdAt: JETZT }).run();
    t.db.insert(lagerorte).values({ id: "r4", name: "R4", typ: "fahrzeug", aktiv: true, templateId: "v2" }).run();
    const vorher = abdruck();
    const w = await geht(V, { art: "verbinden", einheiten: ["r4"] });
    expect(soll("r4").map((z) => [z.artikelId, z.soll])).toEqual([["a1", 4], ["a2", 2]]);
    expect(abweichungen(t.db, "r4")).toEqual([]);
    await zurueck(w);
    expect(soll("r4")).toEqual([]);
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "r4")).get()!.templateId).toBe("v2");
    expect(abdruck()).toBe(vorher);
  });

  it("geht nur an einer Vorlage und nur mit Einheiten, die es gibt", async () => {
    await gehtNicht(R1, { art: "verbinden", einheiten: ["r2"] });
    await gehtNicht(V, { art: "verbinden", einheiten: ["fehlt"] });
  });
});

describe("Verfall im Blatt (IDA-548)", () => {
  const wer = { erfasstAt: JETZT, quelleTyp: "oidc" as const, quelleId: "u-admin" };
  const zeile = (id: string) => fachBlatt(t.db, R1, JETZT)!.positionen.find((p) => p.id === id)!.verfall;
  beforeEach(() => {
    t.db.insert(sollPositionen).values({ id: "r1-x", fahrzeugId: "r1", fachLabel: "Rucksack", artikelId: "a1", soll: 4, sort: 9 }).run();
    t.db.insert(lagerortVerfall).values({ id: "lv", lagerortId: "r1", artikelId: "a1", verfall: "2026-03", ...wer }).run();
  });

  it("warnt nur an dem Fach, in dem das abgelaufene Stück liegt", () => {
    t.db.insert(fachVerfall).values([
      { id: "f1", sollPositionId: "r1-t1", verfall: "2026-03", ...wer },
      { id: "f2", sollPositionId: "r1-x", verfall: "2030-01", ...wer },
    ]).run();
    expect(zeile("r1-t1")).toEqual({ monat: "2026-03", text: "abgelaufen 03/26", ton: "rot" });
    expect(zeile("r1-x")).toMatchObject({ monat: "2030-01", ton: "ok" });
    const hinweis = (n: string) => fachBlatt(t.db, R1, JETZT)!.faecher.find((f) => f.name === n)!.hinweis ?? "";
    expect(hinweis("Schrank")).toContain("1 abgelaufen");
    expect(hinweis("Rucksack")).not.toContain("abgelaufen");
  });

  it("sagt dazu, wenn das Fach nicht erfasst ist, und verschweigt die Warnung nirgends", () => {
    for (const id of ["r1-t1", "r1-x"]) expect(zeile(id)).toMatchObject({ text: "abgelaufen 03/26, Fach nicht erfasst", ton: "rot" });
  });
});
