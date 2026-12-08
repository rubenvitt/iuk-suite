import { describe, expect, it } from "vitest";
import { zaehle } from "./auszaehlung";
import { bildDateiname, enthaltungenZeigen, ergebnisAnzeige, wenigeStimmen, zahlenZeile } from "./ergebnisAnzeige";

const kandidaten = [{ id: "a", name: "Anna", zusatz: null }, { id: "b", name: "Ben", zusatz: "Gruppe 2" }, { id: "c", name: "Cem", zusatz: null }];
const wahl = { titel: "Wahl", art: "auswahl" as const, plaetze: 1, kandidaten, ausgegeben: 10 };
const rahmen = { art: "auswahl" as const, kandidatenIds: ["a", "b", "c"], plaetze: 1 };

describe("ergebnisAnzeige", () => {
  it("Auswahl: Namen, Anteile an den gültigen Zetteln, Ungültige zählen nicht mit", () => {
    const e = zaehle([{ art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["b"] }, { art: "auswahl", enthaltung: true }], rahmen, 2);
    const a = ergebnisAnzeige(wahl, e);
    expect(a).toMatchObject({ abgegeben: 6, gueltig: 4, ungueltig: 2, enthaltungen: 1, ausgegeben: 10, gleichstand: false });
    expect(a.zeilen.map((z) => [z.name, z.anteil, z.gewaehlt, z.stichwahl, z.zahlText])).toEqual([
      ["Anna", 0.5, true, false, "2 Stimmen"],
      ["Ben", 0.25, false, false, "1 Stimme"],
      ["Cem", 0, false, false, "0 Stimmen"],
    ]);
    expect(zahlenZeile(a)).toBe("Beteiligung 6 von 10 · 1 Enthaltung · 2 ungültig");
  });

  it("Gleichstand: die Gruppe an der Grenze ist „Stichwahl“, niemand daraus gewählt", () => {
    const e = zaehle([{ art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["b"] }], rahmen);
    const a = ergebnisAnzeige(wahl, e);
    expect(a.gleichstand).toBe(true);
    expect(a.zeilen.filter((z) => z.stichwahl).map((z) => z.name)).toEqual(["Anna", "Ben"]);
    expect(a.zeilen.some((z) => z.gewaehlt)).toBe(false);
    expect(zahlenZeile(a)).toBe("Beteiligung 2 von 10 · 0 Enthaltungen");
  });

  it("Einzeln: Ja-, Nein- und Enthaltungsanteile", () => {
    const r = { art: "einzeln" as const, kandidatenIds: ["a"], plaetze: 1 };
    const e = zaehle([{ art: "einzeln", je: { a: "ja" } }, { art: "einzeln", je: { a: "ja" } }, { art: "einzeln", je: { a: "nein" } }, { art: "einzeln", je: { a: "enthaltung" } }], r);
    const [z] = ergebnisAnzeige({ ...wahl, art: "einzeln", kandidaten: [kandidaten[0]] }, e).zeilen;
    expect([z.anteil, z.anteilNein, z.anteilEnthaltung, z.gewaehlt, z.zahlText]).toEqual([0.5, 0.25, 0.25, true, "2 Ja · 1 Nein · 1 Enthaltung"]);
  });

  it("Einzeln: keine Summe der Enthaltungen in der Fußzeile — sie steht je Person an der Zeile", () => {
    const r = { art: "einzeln" as const, kandidatenIds: ["a"], plaetze: 1 };
    const e = zaehle([{ art: "einzeln", je: { a: "ja" } }, { art: "einzeln", je: { a: "enthaltung" } }], r, 1);
    const a = ergebnisAnzeige({ ...wahl, art: "einzeln", kandidaten: [kandidaten[0]] }, e);
    expect(enthaltungenZeigen(a)).toBe(false);
    expect(zahlenZeile(a)).toBe("Beteiligung 3 von 10 · 1 ungültig");
    expect(zahlenZeile(a)).not.toContain("Enthaltung");
  });

  it("Hilfen", () => {
    expect([0, 1, 2, 3].map(wenigeStimmen)).toEqual([false, true, true, false]);
    expect(bildDateiname("Wahl der Jugendsprecher:in 2027 — Süd", "quer")).toBe("ergebnis-wahl-der-jugendsprecher-in-2027-sued-quer.png");
    expect(bildDateiname("🎉", "hoch")).toBe("ergebnis-wahl-hoch.png");
  });
});
