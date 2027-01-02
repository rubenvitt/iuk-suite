import { describe, expect, it } from "vitest";
import type { Seite } from "./laufweg";
import { beschrifte, fachTexte, skizzeFuer, type SkizzenFach } from "./skizze";

const fach = (name: string, seite: Seite, reihenfolge: number, kasten?: SkizzenFach["kasten"]): SkizzenFach =>
  ({ name, seite, reihenfolge, kasten });
const texte = (k: ReturnType<typeof skizzeFuer>) => k.kaesten.map((f) => f.zeilen.join(" "));
const alle = (f: SkizzenFach[]) => new Set(f.map((x) => x.name));

describe("Skizze im Check (IDA-529)", () => {
  /** Der Fall vom 30.12.2026: drei Fächer innen, siebzehn darunter. */
  const viele = [
    ...[1, 2, 3].map((n) => fach(`Fach ${n}`, "innen", n)),
    ...Array.from({ length: 17 }, (_, i) => fach(`Fach ${i + 4}`, "tragbar", i + 1)),
  ];

  const bedient = (f: SkizzenFach[], umriss: Parameters<typeof skizzeFuer>[1], dran = alle(f)) =>
    skizzeFuer(f, umriss, dran).kaesten.filter((k) => k.bedient).map((k) => k.name);

  it("zeichnet nur, was am Fahrzeug liegt; siebzehn tragbare Fächer bleiben der Liste", () => {
    const k = skizzeFuer(viele, "lang", alle(viele));
    expect(texte(k)).toEqual(["1", "2", "3"]);
    expect(bedient(viele, "lang")).toEqual(["Fach 1", "Fach 2", "Fach 3"]);
    // Neben dem Fahrzeug steht nichts, also ist der Ausschnitt nur so hoch wie das Fahrzeug.
    expect(k.ausschnitt.hoehe).toBe(114);
  });

  it("bedient im Kurzcheck nur die gezogenen Fächer, am Fahrzeug bleibt jedes stehen", () => {
    const dran = new Set(["Fach 2", "Fach 13"]);
    expect(skizzeFuer(viele, "lang", dran).kaesten.map((f) => f.name)).toEqual(["Fach 1", "Fach 2", "Fach 3"]);
    expect(bedient(viele, "lang", dran)).toEqual(["Fach 2"]);
  });

  it("beschriftet wenige Fächer mit Zahl oder kurzem Namen", () => {
    const f = [fach("Fach 1 – Verbandmaterial", "links", 1), fach("Fach 2", "rechts", 1), fach("Heck – Geräte", "heck", 1)];
    expect(texte(skizzeFuer(f, "lang", alle(f)))).toEqual(["1", "2", "Heck"]);
    expect(bedient(f, "lang")).toHaveLength(3);
  });

  it("zeichnet zu kleine Fächer am Fahrzeug, bedient sie aber nicht", () => {
    const f = Array.from({ length: 12 }, (_, i) =>
      fach(`Fach ${i + 1}`, "innen", i + 1, { x: 4 + i, y: 4, breite: 1, hoehe: 3 }));
    expect(skizzeFuer(f, "lang", alle(f)).kaesten).toHaveLength(12);
    expect(bedient(f, "lang")).toEqual([]);
  });

  it("schreibt bei gleicher Kurzform den ganzen Namen", () => {
    const f = [fach("Heck – Geräte", "heck", 1), fach("Heck – Trage", "heck", 2)];
    const t = texte(skizzeFuer(f, "kurz", alle(f)));
    expect(t[0]).toMatch(/Heck.*Ger/);
    expect(t[1]).toMatch(/Heck.*Tra/);
  });

  it("lässt keinen Kasten leer, und nichts ragt über seinen Rand", () => {
    const namen = ["Schrank links oben", "Infusionsmaterial", "Beatmung", "Fach 14", "Deckelfach innen", "Verbandmaterial groß und klein"];
    const groessen = [[1, 1], [1, 3], [3, 1], [12, 1], [3, 3], [4, 3], [3, 10], [5, 3]] as const;
    for (const [breite, hoehe] of groessen) for (const name of namen) {
      const f = [fach(name, "innen", 1, { x: 8, y: 4, breite, hoehe })];
      const [k] = skizzeFuer(f, "lang", alle(f)).kaesten;
      const laenge = Math.max(...k!.zeilen.map((z) => z.length)) * 0.62 * k!.schrift;
      const dicke = (1 + (k!.zeilen.length - 1) * 1.1) * k!.schrift;
      expect(k!.zeilen.join("").length, `${name} in ${breite}x${hoehe}`).toBeGreaterThan(0);
      expect(k!.schrift).toBeGreaterThan(breite * hoehe === 1 ? 3 : 6);
      expect(laenge).toBeLessThanOrEqual((k!.hochkant ? hoehe : breite) * 10 - 2);
      expect(dicke).toBeLessThanOrEqual((k!.hochkant ? breite : hoehe) * 10 - 2);
    }
  });

  it("bricht um, stellt hochkant und kürzt erst zuletzt", () => {
    const eins = (name: string, breite: number, hoehe: number) => {
      const f = [fach(name, "innen", 1, { x: 8, y: 4, breite, hoehe })];
      return skizzeFuer(f, "lang", alle(f)).kaesten[0]!;
    };
    expect(eins("Deckelfach", 12, 1)).toMatchObject({ zeilen: ["Deckelfach"], hochkant: false });
    expect(eins("Seitenfach", 3, 10)).toMatchObject({ zeilen: ["Seitenfach"], hochkant: true });
    expect(eins("Infusionsmaterial", 4, 3).zeilen[0]).toMatch(/^Infus.*…$/);
  });

  it("nennt eine Tasche beim Namen und trennt lange Wörter an der Fuge", () => {
    const k = { x: 0, y: 0, breite: 5, hoehe: 2 };
    expect(beschrifte("Notfallrucksack", [], k).zeilen).toEqual(["Notfall-", "rucksack"]);
    expect(beschrifte("Absaugkoffer", [], k).zeilen.join("").replace("-", "")).toBe("Absaugkoffer");
    expect(beschrifte("Kindernotfallrucksack", [], { ...k, breite: 8, hoehe: 3 }).zeilen.join("").replaceAll("-", "")).toBe("Kindernotfallrucksack");
  });

  it("kommt ohne Umriss aus", () => {
    const f = [fach("Fach 1", "innen", 1, { x: 0, y: 0, breite: 10, hoehe: 8 })];
    expect(skizzeFuer(f, "ohne", alle(f)).ausschnitt).toEqual({ x: -2, y: -2, breite: 104, hoehe: 84 });
  });

  it("nimmt die Zahl vom Fach, sonst den Namen und seine Kurzformen", () => {
    expect(fachTexte("Fach 12 – Infusion")).toEqual(["12"]);
    expect(fachTexte("fach 3a")).toEqual(["3a"]);
    expect(fachTexte("Heck – Geräte")).toEqual(["Heck – Geräte", "Heck"]);
    expect(fachTexte("G1")).toEqual(["G1"]);
  });
});
