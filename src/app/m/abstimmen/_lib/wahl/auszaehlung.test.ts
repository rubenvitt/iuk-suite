import { describe, expect, it } from "vitest";
import { zaehle } from "./auszaehlung";
import type { Stimmzettel } from "./stimmzettel";

const ja = (je: Record<string, "ja" | "nein" | "enthaltung">): Stimmzettel => ({ art: "einzeln", je });
const wahl = (ids: string[]): Stimmzettel => ({ art: "auswahl", gewaehlt: ids });
const enth: Stimmzettel = { art: "auswahl", enthaltung: true };
const mal = <T>(n: number, z: T): T[] => Array.from({ length: n }, () => z);

describe("zaehle – einzeln", () => {
  const w = { art: "einzeln" as const, kandidatenIds: ["a"], plaetze: 1 };
  it("Ja 3 / Nein 3 → nicht gewählt", () => {
    const e = zaehle([...mal(3, ja({ a: "ja" })), ...mal(3, ja({ a: "nein" }))], w);
    expect(e.zeilen).toEqual([{ kandidatId: "a", ja: 3, nein: 3, enthaltung: 0, stimmen: 3, gewaehlt: false }]);
    expect(e.gleichstand).toBe(false);
  });
  it("Ja 4 / Nein 3 / Enthaltung 2 → gewählt, Enthaltungen gezählt", () => {
    const e = zaehle([...mal(4, ja({ a: "ja" })), ...mal(3, ja({ a: "nein" })), ...mal(2, ja({ a: "enthaltung" }))], w);
    expect(e.abgegeben).toBe(9);
    expect(e.enthaltungen).toBe(2);
    expect(e.zeilen[0]).toEqual({ kandidatId: "a", ja: 4, nein: 3, enthaltung: 2, stimmen: 4, gewaehlt: true });
  });
  it("ein Zettel gilt nur als Enthaltung, wenn er bei allen Personen enthält", () => {
    const w2 = { art: "einzeln" as const, kandidatenIds: ["a", "b"], plaetze: 2 };
    const e = zaehle([ja({ a: "enthaltung", b: "ja" }), ja({ a: "enthaltung", b: "enthaltung" })], w2);
    expect(e.enthaltungen).toBe(1);
    expect(e.zeilen.map((z) => z.kandidatId)).toEqual(["a", "b"]);
  });
});

describe("zaehle – auswahl", () => {
  const w = { art: "auswahl" as const, kandidatenIds: ["a", "b", "c"], plaetze: 1 };
  it("A5 B5 C2 bei 1 Platz → Gleichstand, niemand gewählt", () => {
    const e = zaehle([...mal(5, wahl(["a"])), ...mal(5, wahl(["b"])), ...mal(2, wahl(["c"]))], w);
    expect(e.gleichstand).toBe(true);
    expect(e.zeilen.filter((z) => z.gewaehlt)).toEqual([]);
  });
  it("A5 B4 C4 bei 1 Platz → A gewählt, kein Gleichstand", () => {
    const e = zaehle([...mal(5, wahl(["a"])), ...mal(4, wahl(["b"])), ...mal(4, wahl(["c"]))], w);
    expect(e.gleichstand).toBe(false);
    expect(e.zeilen[0]).toMatchObject({ kandidatId: "a", stimmen: 5, gewaehlt: true });
    expect(e.zeilen.filter((z) => z.gewaehlt).map((z) => z.kandidatId)).toEqual(["a"]);
  });
  it("Gleichstand an der Grenze: wer darüber liegt, bleibt gewählt", () => {
    const w2 = { art: "auswahl" as const, kandidatenIds: ["a", "b", "c", "d"], plaetze: 2 };
    const e = zaehle([...mal(6, wahl(["a"])), ...mal(3, wahl(["b"])), ...mal(3, wahl(["c"])), wahl(["d"])], w2);
    expect(e.gleichstand).toBe(true);
    expect(e.zeilen.filter((z) => z.gewaehlt).map((z) => z.kandidatId)).toEqual(["a"]);
  });
  it("Zeilen absteigend nach Stimmen", () => {
    const e = zaehle([wahl(["c"]), wahl(["c", "b"])], { ...w, plaetze: 2 });
    expect(e.zeilen.map((z) => [z.kandidatId, z.stimmen])).toEqual([["c", 2], ["b", 1], ["a", 0]]);
    expect(e.zeilen.map((z) => z.gewaehlt)).toEqual([true, true, false]);
  });
  it("ohne Stimmen ist niemand gewählt, auch kein Gleichstand", () => {
    const e = zaehle([enth, enth], { ...w, plaetze: 2 });
    expect(e.gleichstand).toBe(false);
    expect(e.zeilen.every((z) => !z.gewaehlt)).toBe(true);
  });
  it("ungültige Zettel werden durchgereicht und zählen bei abgegeben mit", () => {
    const e = zaehle([wahl(["a"]), enth], w, 3);
    expect(e.ungueltig).toBe(3);
    expect(e.abgegeben).toBe(5);
    expect(e.enthaltungen).toBe(1);
    expect(zaehle([], w).ungueltig).toBe(0);
  });
  it("Enthaltungen gezählt", () => {
    const e = zaehle([wahl(["a"]), enth, enth], w);
    expect(e.abgegeben).toBe(3);
    expect(e.enthaltungen).toBe(2);
    expect(e.zeilen[0]).toMatchObject({ kandidatId: "a", stimmen: 1, gewaehlt: true });
  });
});
