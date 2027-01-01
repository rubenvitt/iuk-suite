import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  artikel, buchungen, chargen, fachplaene, faecher, fahrzeugTemplates, lagerorte, lagerortVerfall, plomben,
  sollPositionen, templatePositionen,
} from "../../_db/schema";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { einheitKarten, verbundenMit, vorlagenKarten } from "./karten";

const JETZT = new Date("2026-08-07T12:00:00Z");
let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-karten-");
  t.db.insert(fahrzeugTemplates).values([
    { id: "v", name: "RTW", aktiv: true, createdAt: JETZT },
    { id: "alt", name: "Alte Vorlage", aktiv: false, createdAt: JETZT },
  ]).run();
  t.db.insert(artikel).values(["Binde", "Tuch"].map((name) => ({
    id: name, name, einheit: "Stk", fach: "A", mindestbestand: 0, aktiv: true, createdAt: JETZT,
  }))).run();
  t.db.insert(templatePositionen).values({ id: "tp", templateId: "v", fachLabel: "Fach 1", sort: 1, artikelId: "Binde", soll: 4 }).run();
  t.db.insert(lagerorte).values([
    { id: "r1", name: "RTW 1", typ: "fahrzeug" as const, kennung: "UE-1", aktiv: true, einheitenart: "fahrzeug" as const, templateId: "v" },
    { id: "r2", name: "RTW 2", typ: "fahrzeug" as const, kennung: null, aktiv: true, einheitenart: null, templateId: "v" },
    { id: "r3", name: "RTW 3", typ: "fahrzeug" as const, kennung: null, aktiv: false, einheitenart: "fahrzeug" as const, templateId: null },
    { id: "s", name: "San-Tasche", typ: "fahrzeug" as const, kennung: null, aktiv: true, einheitenart: "tasche" as const, templateId: "alt" },
  ]).run();
  t.db.insert(sollPositionen).values([
    { id: "r1-b", fahrzeugId: "r1", fachLabel: "Fach 1", sort: 1, artikelId: "Binde", soll: 4, templatePositionId: "tp" },
    { id: "r2-b", fahrzeugId: "r2", fachLabel: "Fach 1", sort: 1, artikelId: "Binde", soll: 2, templatePositionId: "tp", ueberschrieben: true },
  ]).run();
});
afterEach(() => t.schliessen());

const texte = (id: string) => einheitKarten(t.db, "fahrzeug", JETZT).find((k) => k.id === id)!.zeilen;
function auffuellen(menge: number): void {
  t.db.insert(chargen).values({ id: "c", artikelId: "Binde", chargenNr: "L", verfall: "2030-01", createdAt: JETZT }).onConflictDoNothing().run();
  t.db.insert(buchungen).values({ id: `b${menge}`, ts: JETZT, typ: "zugang", artikelId: "Binde", chargeId: "c", lagerortId: "r1", menge, quelleTyp: "system", quelleId: "t" }).run();
}
const verfall = (monat: string) => t.db.insert(lagerortVerfall).values({
  id: monat, lagerortId: "r1", artikelId: "Binde", verfall: monat, erfasstAt: JETZT, quelleTyp: "system", quelleId: "t",
}).run();

describe("Karten der Einheiten", () => {
  it("trennt Fahrzeuge und Taschen; ohne Art steht eine Einheit bei den Fahrzeugen und sagt es", () => {
    expect(einheitKarten(t.db, "tasche", JETZT).map((k) => k.name)).toEqual(["San-Tasche"]);
    expect(einheitKarten(t.db, "fahrzeug", JETZT).map((k) => k.id).sort()).toEqual(["r1", "r2", "r3"]);
    expect(texte("r2")).toContainEqual({ text: "Fahrzeug oder Tasche?", rot: false });
    expect(einheitKarten(t.db, "fahrzeug", JETZT).find((k) => k.id === "r3")!.aktiv).toBe(false);
  });

  it("zeigt Rotes zuerst; „Vollständig“ gibt ohne Verfallsdaten keine Entwarnung", () => {
    expect(texte("r1")).toEqual([{ text: "1 unter Soll", rot: true }, { text: "noch nie geprüft", rot: false }]);
    auffuellen(4);
    expect(texte("r1").map((z) => z.text)).toEqual(["Vollständig", "Verfall fehlt bei 1 von 1", "noch nie geprüft"]);
    verfall("2030-01");
    expect(texte("r1").map((z) => z.text)).toEqual(["Vollständig", "noch nie geprüft"]);
    t.db.delete(lagerortVerfall).run();
    verfall("2025-01");
    expect(texte("r1")[0]).toEqual({ text: "1 abgelaufen", rot: true });
    expect(texte("r3")[0]).toEqual({ text: "Noch ohne Material", rot: false });
  });

  it("stellt Abgelaufenes nach oben und färbt das Fach im Grundriss", () => {
    t.db.insert(fachplaene).values({ id: "p", name: "RTW", createdAt: JETZT }).run();
    t.db.insert(faecher).values({ id: "f", fachplanId: "p", name: "Fach 1", seite: "innen", reihenfolge: 1 }).run();
    t.db.update(lagerorte).set({ fachplanId: "p" }).where(eq(lagerorte.id, "r1")).run();
    auffuellen(4);
    verfall("2025-01");
    const karten = einheitKarten(t.db, "fahrzeug", JETZT);
    expect(karten[0]!.id).toBe("r1");
    expect(karten[0]!.faecher).toMatchObject([{ name: "Fach 1", hinweis: expect.any(String) }]);
  });

  it("zählt, was noch in kein Fach gelegt ist", () => {
    t.db.insert(plomben).values({ id: "pl", lagerortId: "r1", bezeichnung: "Koffer", fachLabel: null, aktiv: true, createdAt: JETZT }).run();
    expect(texte("r1").map((z) => z.text)).toContain("1 ohne Fach");
  });

  it("gibt der Suche Kennung, Art, Vorlage und was zu tun ist", () => {
    const { suche } = einheitKarten(t.db, "fahrzeug", JETZT).find((k) => k.id === "r1")!;
    for (const wort of ["UE-1", "Fahrzeug", "RTW", "unter Soll"]) expect(suche).toContain(wort);
  });
});

describe("Karten der Vorlagen", () => {
  it("nennen ihre Einheiten und wie viele abweichen", () => {
    const [alt, rtw] = vorlagenKarten(t.db, JETZT);
    expect(rtw!.zeilen.map((z) => z.text)).toEqual(["RTW 1, RTW 2", "1 weicht ab"]);
    expect(alt).toMatchObject({ name: "Alte Vorlage", aktiv: false });
  });

  it("die Vorlage zeigt Abweichungen je Einheit und bietet die übrigen an", () => {
    const { einheiten, weitere } = verbundenMit(t.db, "v");
    expect(einheiten.map((e) => [e.name, e.anders])).toEqual([
      ["RTW 1", []],
      ["RTW 2", [{ templatePositionId: "tp", name: "Binde", hier: "2", vorlage: "4", bewusst: true }]],
    ]);
    // Stillgelegte (RTW 3) kommen nicht neu dazu.
    expect(weitere).toEqual([{ id: "s", name: "San-Tasche", bisher: "Alte Vorlage" }]);
  });
});
