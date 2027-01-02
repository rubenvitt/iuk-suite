import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { artikel, fachplaene, faecher, fahrzeugTemplates, geraete, lagerorte, plomben, sollPositionen, templatePositionen } from "../_db/schema";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../_lib/zugang", () => ({ requireLagerbuchAdmin: async () => ({ sub: "u", groups: ["lagerbuch"], name: "A. Verwaltung", email: null }) }));
vi.mock("@/app/m/wartung/_lib/lagerbuchLauf", () => ({ lagerbuchAbgleichen: () => {} }));
vi.mock("../_db/client", () => ({ getDb: () => { throw new Error("getDb() im Test"); } }));

import type { FachpflegeErgebnis, Tat, Ziel } from "../_lib/fachpflege";
import { fachBlatt } from "../_lib/lesepfade/fachblatt";
import { faecherVonPlan, grundrissFuerEinheit, lagenFuerEinheit } from "../_lib/lesepfade/fachplaene";
import { checklisteFuerFahrzeug } from "../_lib/lesepfade/checkliste";
import { fachpflege, fachpflegeRueckgaengig } from "./faecher";
import { fachLoeschen, fachplanLoeschen, fachSpeichern, grundrissSpeichern } from "./fachplaene";

const JETZT = new Date("2027-01-01T10:00:00Z");
const R1: Ziel = { art: "einheit", id: "r1" };
let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-actions-taschen-");
  for (const [id, name] of [["a1", "Mullbinde"], ["a2", "Guedel-Tubus"], ["a3", "Schere"]] as const) {
    t.db.insert(artikel).values({ id, name, einheit: "Stk.", fach: "A1", createdAt: JETZT }).run();
  }
  t.db.insert(fachplaene).values({ id: "p", name: "RTW", createdAt: JETZT }).run();
  ([["Fach 1", "links"], ["Notfallrucksack", "tragbar"], ["Fach 2", "rechts"]] as const).forEach(([name, seite], i) =>
    t.db.insert(faecher).values({ id: `f${i}`, fachplanId: "p", name, seite, reihenfolge: 1, schritt: i + 1 }).run());
  for (const id of ["r1", "r2"]) {
    t.db.insert(lagerorte).values({ id, name: id.toUpperCase(), typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", fachplanId: "p" }).run();
    t.db.insert(sollPositionen).values([
      { id: `${id}-1`, fahrzeugId: id, fachLabel: "Fach 1", artikelId: "a1", soll: 2, sort: 1 },
      { id: `${id}-2`, fahrzeugId: id, fachLabel: "Notfallrucksack", artikelId: "a2", soll: 1, sort: 1 },
      { id: `${id}-3`, fahrzeugId: id, fachLabel: "Notfallrucksack", artikelId: "a3", soll: 1, sort: 2 },
    ]).run();
  }
  t.db.insert(plomben).values({ id: "pl", lagerortId: "r1", bezeichnung: "Rucksack", fachLabel: "Notfallrucksack", createdAt: JETZT }).run();
  t.db.insert(geraete).values({ id: "g", name: "AED", typ: "medizin", barcode: "1", lagerortId: "r1", fachLabel: "Notfallrucksack", createdAt: JETZT }).run();
});
afterEach(() => t.schliessen());

async function geht(tat: Tat): Promise<FachpflegeErgebnis> {
  const erg = await fachpflege({ ziel: R1, tat }, t.db);
  expect(erg).toMatchObject({ ok: true });
  return (erg as { ok: true; wert: FachpflegeErgebnis }).wert;
}
const gehtNicht = async (tat: Tat) => ((await fachpflege({ ziel: R1, tat }, t.db)) as { fehler: string }).fehler;
const namen = (plan = "p") => faecherVonPlan(t.db, plan).map((f) => f.name);
const abdruck = () => JSON.stringify([faecher, fachplaene, sollPositionen, plomben, geraete, lagerorte].map((x) => t.db.select().from(x as typeof faecher).all()));
const RUCKSACK = ["Deckelfach", "Hauptfach", "Vorderfach", "Seitentasche links", "Seitentasche rechts"].map((n) => `Notfallrucksack – ${n}`);

describe("Tasche einrichten", () => {
  it("kommt mit ihren üblichen Fächern hinter das Fahrzeug, der Inhalt bleibt erst ohne Fach", async () => {
    const vorher = abdruck();
    const w = await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" });
    expect(w.fach).toBe("Notfallrucksack");
    expect(namen()).toEqual(["Fach 1", "Fach 2", ...RUCKSACK, "Notfallrucksack"]);
    expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, "r1-2")).get()!.fachLabel).toBe("Notfallrucksack");
    const g = grundrissFuerEinheit(t.db, "r2")!;
    expect(g.faecher.map((f) => f.name)).toEqual(["Fach 1", "Fach 2", "Notfallrucksack"]);
    expect(g.taschen).toMatchObject([{ name: "Notfallrucksack", umriss: "rucksack", ort: null }]);
    expect(g.taschen[0]!.faecher.map((f) => f.anzeige)[0]).toBe("Deckelfach");
    await fachpflegeRueckgaengig(w.zurueck, t.db);
    expect(abdruck()).toBe(vorher);
  });
  it("fasst Fächer mit gleichem Kopf zusammen und behält ihren Inhalt", async () => {
    await geht({ art: "fach-name", fach: "Notfallrucksack", name: "Rucksack - Deckel" });
    await geht({ art: "fach-name", fach: "Fach 2", name: "Rucksack – Front" });
    await geht({ art: "tasche-neu", fach: "Rucksack - Deckel", umriss: "rucksack" });
    expect(namen()).toEqual(["Fach 1", "Rucksack – Deckel", "Rucksack – Front", "Rucksack"]);
    expect(t.db.select().from(geraete).get()!.fachLabel).toBe("Rucksack – Deckel");
  });
  it("macht aus „Heck – links“ keine Tasche „Heck“", async () => {
    await geht({ art: "fach-name", fach: "Fach 1", name: "Heck – links" });
    await geht({ art: "fach-name", fach: "Fach 2", name: "Heck – rechts" });
    expect((await geht({ art: "tasche-neu", fach: "Heck – links", umriss: "koffer" })).fach).toBe("Heck – links");
  });
  it("weist eine Tasche in der Tasche ab", async () => {
    await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" });
    expect(await gehtNicht({ art: "tasche-neu", fach: RUCKSACK[0]!, umriss: "koffer" })).toMatch(/gehört schon/);
  });
});

describe("Tasche pflegen", () => {
  beforeEach(async () => { await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" }); });

  it("benennt ein Fach kurz und die Tasche mit allen Fächern um, samt Inhalt auf jeder Einheit", async () => {
    await geht({ art: "legen", fach: RUCKSACK[0]!, dinge: [{ art: "soll", id: "r1-2" }, { art: "geraet", id: "g" }] });
    expect((await geht({ art: "fach-name", fach: RUCKSACK[0]!, name: "Deckel" })).fach).toBe("Notfallrucksack – Deckel");
    expect((await geht({ art: "fach-name", fach: "Notfallrucksack", name: "Rucksack A" })).fach).toBe("Rucksack A");
    expect(t.db.select().from(geraete).get()!.fachLabel).toBe("Rucksack A – Deckel");
    expect(t.db.select().from(plomben).get()!.fachLabel).toBe("Rucksack A");
    expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, "r2-2")).get()!.fachLabel).toBe("Rucksack A");
    expect(await gehtNicht({ art: "fach-name", fach: "Rucksack A – Deckel", name: "Hauptfach" })).toMatch(/gibt es schon/);
    expect(await gehtNicht({ art: "fach-name", fach: "Rucksack A", name: "Fach 1" })).toMatch(/gibt es schon/);
  });
  it("legt ein Fach in der Tasche an; ein neues Fach am Fahrzeug bleibt vor ihr", async () => {
    expect((await geht({ art: "fach-neu", tasche: "Notfallrucksack" })).fach).toBe("Notfallrucksack – Fach 1");
    await geht({ art: "fach-neu" });
    expect(namen().slice(0, 3)).toEqual(["Fach 1", "Fach 2", "Fach 4"]);
    expect(namen().slice(-2)).toEqual(["Notfallrucksack – Fach 1", "Notfallrucksack"]);
  });
  it("lässt sich vor das Fahrzeug ordnen, und der Rundgang lässt sie dort", async () => {
    await geht({ art: "fach-folge", faecher: [...RUCKSACK, "Notfallrucksack", "Fach 2", "Fach 1"] });
    expect(namen()).toEqual([...RUCKSACK, "Notfallrucksack", "Fach 2", "Fach 1"]);
    await geht({ art: "rundgang" });
    expect(namen()).toEqual([...RUCKSACK, "Notfallrucksack", "Fach 1", "Fach 2"]);
    expect(lagenFuerEinheit(t.db, "r1").get("fach 1")!.schritt).toBe(7);
  });
  it("löst sich auf, ohne dass etwas verloren geht", async () => {
    await geht({ art: "legen", fach: RUCKSACK[1]!, dinge: [{ art: "soll", id: "r1-2" }] });
    await geht({ art: "tasche-weg", fach: "Notfallrucksack" });
    expect(grundrissFuerEinheit(t.db, "r1")!.taschen).toEqual([]);
    expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, "r1-2")).get()!.fachLabel).toBe(RUCKSACK[1]);
  });
  it("geht erst leer weg, dann mit allen Fächern", async () => {
    expect(await gehtNicht({ art: "fach-weg", fach: "Notfallrucksack" })).toMatch(/Material/);
    expect(namen()).toHaveLength(8);
    for (const id of ["r1", "r2"]) {
      const erg = await fachpflege({ ziel: { art: "einheit", id }, tat: { art: "legen", fach: "Fach 1", dinge: [{ art: "soll", id: `${id}-2` }, { art: "soll", id: `${id}-3` }] } }, t.db);
      expect(erg.ok).toBe(true);
    }
    await geht({ art: "fach-weg", fach: "Notfallrucksack" });
    expect(namen()).toEqual(["Fach 1", "Fach 2"]);
    expect(t.db.select().from(geraete).get()!.fachLabel).toBeNull();
  });
  it("kommt beim eigenen Plan mit, mit Umriss und Kästen", async () => {
    const davor = grundrissFuerEinheit(t.db, "r1")!;
    await geht({ art: "nur-hier" });
    expect(t.db.select().from(lagerorte).where(eq(lagerorte.id, "r1")).get()!.fachplanId).not.toBe("p");
    expect(grundrissFuerEinheit(t.db, "r1")!.taschen).toEqual(davor.taschen);
  });
  it("steht auf der Druckliste als eigener Abschnitt hinter dem Fahrzeug", async () => {
    await geht({ art: "legen", fach: RUCKSACK[0]!, dinge: [{ art: "soll", id: "r1-2" }] });
    expect(checklisteFuerFahrzeug(t.db, "r1", JETZT)!.faecher.map((f) => [f.tasche, f.kurz])).toEqual([
      [null, "Fach 1"], ["Notfallrucksack", "Deckelfach"], ["Notfallrucksack", "Ohne Fach"],
    ]);
  });
  it("zeigt auf dem Blatt, was zu welchem Ort gehört", () => {
    const b = fachBlatt(t.db, R1, JETZT)!;
    expect(b.faecher.find((f) => f.name === "Notfallrucksack")).toMatchObject({ umriss: "rucksack", tasche: "Notfallrucksack", anzahl: 3 });
    expect(b.faecher.find((f) => f.name === RUCKSACK[0])).toMatchObject({ umriss: null, tasche: "Notfallrucksack", kasten: { x: 8, y: 2 } });
  });
  it("übersteht die ältere Fachplan-Seite: umbenennen, löschen, Plan löschen", async () => {
    const ruck = faecherVonPlan(t.db, "p").find((f) => f.umriss)!;
    expect(await fachSpeichern({ fachplanId: "p", id: ruck.id, name: "Rucksack A", seite: "tragbar", reihenfolge: 1 }, t.db)).toMatchObject({ ok: true });
    expect(namen()).toContain("Rucksack A – Hauptfach");
    const innen = faecherVonPlan(t.db, "p").find((f) => f.name === "Rucksack A – Hauptfach")!;
    await fachSpeichern({ fachplanId: "p", id: innen.id, name: "Rucksack A – Hauptfach", seite: "links", reihenfolge: 4 }, t.db);
    expect(faecherVonPlan(t.db, "p").find((f) => f.id === innen.id)!.kasten).not.toBeNull();
    expect(await fachLoeschen({ id: ruck.id }, t.db)).toMatchObject({ ok: true });
    expect(namen()).toEqual(["Fach 1", "Fach 2"]);
    t.db.update(lagerorte).set({ fachplanId: null }).run();
    expect(await fachplanLoeschen({ id: "p" }, t.db)).toMatchObject({ ok: true });
  });
});

describe("Fächer zu einer Tasche machen und verschieben (IDA-542)", () => {
  const kurz = (tasche: string | null) => faecherVonPlan(t.db, "p").filter((f) => f.tasche === tasche && !f.umriss).map((f) => f.name);

  it("macht aus gewählten Fächern eine Tasche, samt Inhalt auf jeder Einheit, hinter dem Fahrzeug", async () => {
    const vorher = abdruck();
    const w = await geht({ art: "tasche-aus", faecher: ["Notfallrucksack", "Fach 1"], name: "Rucksack", umriss: "rucksack" });
    expect(w.fach).toBe("Rucksack");
    expect(namen()).toEqual(["Fach 2", "Rucksack – Fach 1", "Rucksack – Notfallrucksack", "Rucksack"]);
    for (const id of ["r1", "r2"]) {
      expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, `${id}-1`)).get()!.fachLabel).toBe("Rucksack – Fach 1");
      expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, `${id}-2`)).get()!.fachLabel).toBe("Rucksack – Notfallrucksack");
    }
    expect(t.db.select().from(geraete).get()!.fachLabel).toBe("Rucksack – Notfallrucksack");
    expect(t.db.select().from(plomben).get()!.fachLabel).toBe("Rucksack – Notfallrucksack");
    const kaesten = grundrissFuerEinheit(t.db, "r2")!.taschen[0]!.faecher.map((f) => JSON.stringify(f.kasten));
    expect(new Set(kaesten).size).toBe(2);
    await fachpflegeRueckgaengig(w.zurueck, t.db);
    expect(abdruck()).toBe(vorher);
  });
  it("lässt den Taschennamen vor den Fächern weg, mit und ohne Strich", async () => {
    await geht({ art: "fach-name", fach: "Fach 1", name: "Rucksack Deckel" });
    await geht({ art: "fach-name", fach: "Fach 2", name: "Rucksack - Front" });
    await geht({ art: "tasche-aus", faecher: ["Rucksack Deckel", "Rucksack - Front"], name: "Rucksack", umriss: "rucksack" });
    expect(kurz("Rucksack")).toEqual(["Rucksack – Deckel", "Rucksack – Front"]);
  });
  it("nimmt ein gewähltes Fach mit dem Namen der Tasche als Tasche; ein fremder Name ist vergeben", async () => {
    const vorher = abdruck();
    expect(await gehtNicht({ art: "tasche-aus", faecher: ["Fach 1"], name: "Notfallrucksack", umriss: "rucksack" })).toMatch(/gibt es schon/);
    expect(abdruck()).toBe(vorher);
    await geht({ art: "tasche-aus", faecher: ["Fach 1", "Notfallrucksack"], name: "notfallrucksack", umriss: "rucksack" });
    expect(namen()).toEqual(["Fach 2", "Notfallrucksack – Fach 1", "Notfallrucksack"]);
    expect(t.db.select().from(plomben).get()!.fachLabel).toBe("Notfallrucksack");
  });
  it("schiebt ein Fach hinein und mit altem Namen wieder heraus", async () => {
    await geht({ art: "tasche-aus", faecher: ["Notfallrucksack"], name: "Rucksack", umriss: "rucksack" });
    expect((await geht({ art: "fach-umhaengen", faecher: ["Fach 1"], tasche: "Rucksack" })).fach).toBe("Rucksack – Fach 1");
    expect(kurz(null)).toEqual(["Fach 2"]);
    expect((await geht({ art: "fach-umhaengen", faecher: ["Rucksack – Fach 1"], tasche: null })).fach).toBe("Fach 1");
    expect(kurz(null)).toEqual(["Fach 2", "Fach 1"]);
    expect(t.db.select().from(sollPositionen).where(eq(sollPositionen.id, "r2-1")).get()!.fachLabel).toBe("Fach 1");
  });
  it("schiebt von Tasche zu Tasche und behält bei gleichem Namen den alten dazu", async () => {
    await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" });
    await geht({ art: "tasche-neu", fach: "Fach 1", umriss: "koffer" });
    expect((await geht({ art: "fach-umhaengen", faecher: [RUCKSACK[0]!], tasche: "Fach 1" })).fach).toBe("Fach 1 – Deckelfach");
    expect((await geht({ art: "fach-umhaengen", faecher: [RUCKSACK[1]!], tasche: "Fach 1" })).fach).toBe("Fach 1 – Notfallrucksack – Hauptfach");
  });
  it("lässt das Fahrzeug vorn, auch wenn es zwischendurch kein Fach mehr hatte", async () => {
    await geht({ art: "tasche-aus", faecher: ["Fach 1", "Fach 2", "Notfallrucksack"], name: "Koffer", umriss: "koffer" });
    expect(kurz(null)).toEqual([]);
    await geht({ art: "fach-umhaengen", faecher: ["Koffer – Fach 1", "Koffer – Fach 2"], tasche: null });
    expect(namen()).toEqual(["Fach 1", "Fach 2", "Koffer – Notfallrucksack", "Koffer"]);
  });
  it("verschiebt keine Tasche und nichts, was es nicht gibt", async () => {
    await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" });
    expect(await gehtNicht({ art: "fach-umhaengen", faecher: ["Notfallrucksack"], tasche: null })).toMatch(/Tasche/);
    expect(await gehtNicht({ art: "fach-umhaengen", faecher: ["Fach 1", "Weg"], tasche: "Notfallrucksack" })).toMatch(/nicht mehr/);
    expect(await gehtNicht({ art: "fach-umhaengen", faecher: ["Fach 1"], tasche: "Fach 2" })).toMatch(/nicht mehr/);
  });
  it("geht in einer Vorlage genauso", async () => {
    t.db.insert(fahrzeugTemplates).values({ id: "v", name: "RTW", createdAt: JETZT, fachplanId: "p" }).run();
    t.db.insert(templatePositionen).values({ id: "tp", templateId: "v", fachLabel: "Fach 1", artikelId: "a1", soll: 2, sort: 1 }).run();
    const erg = await fachpflege({ ziel: { art: "vorlage", id: "v" }, tat: { art: "tasche-aus", faecher: ["Fach 1"], name: "Koffer", umriss: "koffer" } }, t.db);
    expect(erg.ok).toBe(true);
    expect(t.db.select().from(templatePositionen).get()!.fachLabel).toBe("Koffer – Fach 1");
  });
  it("behält die geordnete Folge der Fächer, hinein und wieder heraus", async () => {
    await geht({ art: "fach-folge", faecher: ["Fach 2", "Fach 1", "Notfallrucksack"] });
    await geht({ art: "tasche-aus", faecher: ["Fach 1", "Fach 2"], name: "Koffer", umriss: "koffer" });
    expect(kurz("Koffer")).toEqual(["Koffer – Fach 2", "Koffer – Fach 1"]);
    await geht({ art: "fach-umhaengen", faecher: ["Koffer – Fach 1", "Koffer – Fach 2"], tasche: null });
    expect(kurz(null)).toEqual(["Notfallrucksack", "Fach 2", "Fach 1"]);
    await geht({ art: "fach-umhaengen", faecher: ["Fach 1", "Fach 2"], tasche: "Koffer" });
    expect(kurz("Koffer")).toEqual(["Koffer – Fach 2", "Koffer – Fach 1"]);
  });
});

describe("Eigener Umriss (IDA-545)", () => {
  const U = "eigen:3,2,19,10;23,4,6,6" as const;
  it("gilt für Fahrzeug und Tasche, geht in den eigenen Plan mit und lässt sich zurücknehmen", async () => {
    await geht({ art: "tasche-neu", fach: "Notfallrucksack", umriss: "rucksack" });
    const vorher = abdruck();
    const w = await geht({ art: "umriss", umriss: U });
    await fachpflegeRueckgaengig(w.zurueck!, t.db);
    expect(abdruck()).toBe(vorher);

    await geht({ art: "umriss", umriss: U });
    await geht({ art: "tasche-umriss", fach: "Notfallrucksack", umriss: "eigen:5,3,20,9" });
    await geht({ art: "nur-hier" });
    for (const id of ["r1", "r2"]) {
      const g = grundrissFuerEinheit(t.db, id)!;
      expect(g.umriss).toBe(U);
      expect(g.taschen).toMatchObject([{ umriss: "eigen:5,3,20,9" }]);
    }
  });

  it("weist Unlesbares ab, und die Lagekarte des Plans behält ihn", async () => {
    expect(await fachpflege({ ziel: R1, tat: { art: "umriss", umriss: "eigen:kaputt" } }, t.db)).toMatchObject({ ok: false });
    expect(await fachpflege({ ziel: R1, tat: { art: "tasche-umriss", fach: "Notfallrucksack", umriss: "lang" } }, t.db)).toMatchObject({ ok: false });
    expect(await grundrissSpeichern({ fachplanId: "p", umriss: U, kaesten: [] }, t.db)).toMatchObject({ ok: true });
    expect(fachBlatt(t.db, R1, JETZT)!.umriss).toBe(U);
  });
});
