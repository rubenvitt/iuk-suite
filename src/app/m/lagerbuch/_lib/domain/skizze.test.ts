import { describe, expect, it } from "vitest";
import type { Seite } from "./laufweg";
import { fachTexte, skizzeFuer, type SkizzenFach } from "./skizze";

const fach = (name: string, seite: Seite, reihenfolge: number, kasten?: SkizzenFach["kasten"]): SkizzenFach =>
  ({ name, seite, reihenfolge, kasten });
const alle = (f: SkizzenFach[]) => new Set(f.map((x) => x.name));

describe("Skizze im Check (IDA-529)", () => {
  /** Der Fall vom 30.12.2026: drei Fächer innen, siebzehn darunter. */
  const viele = [
    ...[1, 2, 3].map((n) => fach(`Fach ${n}`, "innen", n)),
    ...Array.from({ length: 17 }, (_, i) => fach(`Fach ${i + 4}`, "tragbar", i + 1)),
  ];

  it("gibt vielen Fächern neben dem Fahrzeug Tasten in vollen Zeilen statt winziger Kästen", () => {
    const k = skizzeFuer(viele, "lang", alle(viele));
    expect(k.kaesten.map((f) => f.text)).toEqual(["1", "2", "3"]);
    expect(k.tasten.map((z) => z.length)).toEqual([6, 6, 5]);
    expect(k.tasten.flat().map((t) => t.text)).toEqual(Array.from({ length: 17 }, (_, i) => String(i + 4)));
  });

  it("gilt auch für gespeicherte Kästen, die zu klein sind", () => {
    const gespeichert = viele.map((f, i) => (i < 3 ? f : { ...f, kasten: { x: i - 3, y: 13, breite: 1, hoehe: 2 } }));
    const k = skizzeFuer(gespeichert, "lang", alle(gespeichert));
    expect(k.kaesten).toHaveLength(3);
    expect(k.tasten.flat()).toHaveLength(17);
  });

  it("gibt im Kurzcheck nur den gezogenen Fächern eine Taste, am Fahrzeug bleibt jedes stehen", () => {
    const k = skizzeFuer(viele, "lang", new Set(["Fach 2", "Fach 13"]));
    expect(k.kaesten.map((f) => f.name)).toEqual(["Fach 1", "Fach 2", "Fach 3"]);
    expect(k.tasten.flat().map((t) => t.name)).toEqual(["Fach 13"]);
  });

  it("zeichnet wenige Fächer ohne Tasten", () => {
    const f = [fach("Fach 1 – Verbandmaterial", "links", 1), fach("Fach 2", "rechts", 1), fach("Heck – Geräte", "heck", 1)];
    const k = skizzeFuer(f, "lang", alle(f));
    expect(k.tasten).toEqual([]);
    expect(k.kaesten.map((x) => x.text)).toEqual(["1", "2", "Heck"]);
  });

  it("zeichnet zu kleine Fächer am Fahrzeug weiter, bedient sie aber über Tasten", () => {
    const f = Array.from({ length: 12 }, (_, i) =>
      fach(`Fach ${i + 1}`, "innen", i + 1, { x: 4 + i, y: 4, breite: 1, hoehe: 3 }));
    const k = skizzeFuer(f, "lang", alle(f));
    expect(k.kaesten).toHaveLength(12);
    expect(k.tasten.flat()).toHaveLength(12);
  });

  it("jedes Fach im Check ist genau einmal bedienbar, auch mit gleicher Kurzform", () => {
    const f = [fach("Heck – Geräte", "heck", 1), fach("Heck – Trage", "heck", 2), fach("Notfallrucksack", "tragbar", 1)];
    const k = skizzeFuer(f, "kurz", alle(f));
    expect(k.kaesten.every((x) => x.text === null)).toBe(true);
    expect(k.tasten.flat().map((t) => t.name).sort()).toEqual(["Heck – Geräte", "Heck – Trage", "Notfallrucksack"]);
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
