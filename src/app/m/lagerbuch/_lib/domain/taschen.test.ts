import { describe, expect, it } from "vitest";
import { FLAECHE, GRUNDRISS, TASCHEN_UMRISSE } from "./grundriss";
import { skizzeFuer } from "./skizze";
import { kurzName, nachOrten, nameInTasche, ohneKopf, standort, TASCHEN_FAECHER, taschenName, umrissAusName, voller } from "./taschen";

describe("Namen", () => {
  it("speichert lang und zeigt kurz", () => {
    expect(nameInTasche("Rucksack", "Deckel")).toBe("Rucksack – Deckel");
    expect(nameInTasche("Rucksack", "Rucksack – Deckel")).toBe("Rucksack – Deckel");
    expect(kurzName("rucksack – Deckel", "Rucksack")).toBe("Deckel");
    expect(kurzName("Rucksack", "Rucksack")).toBeNull();
    expect(kurzName("Fach 1", null)).toBe("Fach 1");
    expect(voller("Rucksack – Deckel", "Rucksack")).toBe("Rucksack, Deckel");
    expect(voller("Rucksack", "Rucksack")).toBe("Rucksack");
    expect(umrissAusName("Sauerstoffkoffer")).toBe("koffer");
  });
});

describe("Folge", () => {
  const f = (name: string, tasche: string | null = null) => ({ name, tasche, umriss: name === tasche ? ("rucksack" as const) : null });
  it("hält jeden Ort zusammen, das Fahrzeug zuerst", () => {
    expect(nachOrten([f("1"), f("R", "R"), f("2"), f("R – a", "R"), f("3")]).map((x) => x.name)).toEqual(["1", "2", "3", "R – a", "R"]);
    expect(nachOrten([f("R", "R"), f("1"), f("R – a", "R")]).map((x) => x.name)).toEqual(["R – a", "R", "1"]);
    expect(nachOrten([f("2"), f("1")]).map((x) => x.name)).toEqual(["2", "1"]);
  });
});

describe("Zeichnung", () => {
  it.each(TASCHEN_UMRISSE)("%s: jedes übliche Fach liegt im Umriss, ist beschriftet und antippbar", (u) => {
    const faecher = TASCHEN_FAECHER[u].map((f, i) => ({ name: `T – ${f.name}`, anzeige: f.name, seite: "tragbar" as const, reihenfolge: i + 1, kasten: f.kasten }));
    const z = skizzeFuer(faecher, u, new Set(faecher.map((f) => f.name)));
    expect(z.kaesten.filter((k) => !k.bedient).map((k) => k.anzeige)).toEqual([]);
    const fl = FLAECHE[u];
    for (const { kasten: k } of z.kaesten) {
      expect(k.x * 10).toBeGreaterThanOrEqual(fl.x);
      expect((k.x + k.breite) * 10).toBeLessThanOrEqual(fl.x + fl.breite);
      expect((k.y + k.hoehe) * 10).toBeLessThanOrEqual(fl.y + fl.hoehe);
      expect(k.x + k.breite).toBeLessThanOrEqual(GRUNDRISS.spalten);
    }
  });
  it("erkennt die Tragetasche am Namen", () => {
    expect(umrissAusName("Tragetasche Schienen")).toBe("tragetasche");
    expect(umrissAusName("Sauerstofftasche")).toBe("tasche");
  });
  it("sagt, wo die Tasche im Fahrzeug steht", () => {
    expect(standort({ x: 4, y: 6, breite: 3, hoehe: 2 }, "lang")).toBe("innen hinten");
    expect(standort({ x: 24, y: 2, breite: 3, hoehe: 2 }, "lang")).toBe("links vorn");
    expect(standort({ x: 1, y: 13, breite: 5, hoehe: 2 }, "lang")).toBeNull();
  });
});

describe("Aus Fächern eine Tasche (IDA-542)", () => {
  it("nimmt den Namen der Tasche vorn weg, aber nie den ganzen und nie ein halbes Wort", () => {
    for (const n of ["Rucksack – Deckel", "rucksack - Deckel", "Rucksack Deckel"]) expect(ohneKopf(n, "Rucksack")).toBe("Deckel");
    expect(ohneKopf("Rucksack", "Rucksack")).toBe("Rucksack");
    expect(ohneKopf("Rucksackfach", "Rucksack")).toBe("Rucksackfach");
  });
  it("schlägt den gemeinsamen Anfang vor, wenn er nach einer Tasche klingt", () => {
    expect(taschenName(["Roter Rucksack Deckel", "Roter Rucksack Front"])).toBe("Roter Rucksack");
    expect(taschenName(["Rucksack – Deckel", "Rucksack - Front"])).toBe("Rucksack");
    expect(taschenName(["Rucksack – Deckel"])).toBe("Rucksack");
    expect(taschenName(["Fach 1", "Fach 2"])).toBeNull();
    expect(taschenName([])).toBeNull();
  });
});
