import { describe, expect, it } from "vitest";
import { pruefeAntworten } from "./antworten";
import { werteAus } from "./auswertung";
import { fragenSchema, strukturSignatur, type Frage } from "./fragen";

const opt = [
  { id: "a", text: "A" },
  { id: "b", text: "B" },
  { id: "c", text: "C" },
];
const fragen: Frage[] = [
  { id: "q1", art: "einfach", titel: "Eins", pflicht: true, optionen: opt, sonstiges: true },
  { id: "q2", art: "mehrfach", titel: "Zwei", pflicht: false, optionen: opt, max: 2 },
  { id: "q3", art: "skala", titel: "Drei", pflicht: false, skala: { bis: 5 } },
  { id: "q4", art: "langtext", titel: "Vier", pflicht: false },
  { id: "q5", art: "zahl", titel: "Fünf", pflicht: false, min: 0, max: 10 },
  { id: "q6", art: "datum", titel: "Sechs", pflicht: false },
  { id: "ab", art: "abschnitt", titel: "Teil", pflicht: false },
];

describe("pruefeAntworten", () => {
  it("meldet leere Pflichtfrage nur bei dieser ID", () => {
    const r = pruefeAntworten(fragen, { q1: "", q3: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fehler)).toEqual(["q1"]);
  });
  it("lehnt mehr als max bei mehrfach ab", () => {
    const r = pruefeAntworten(fragen, { q1: "a", q2: ["a", "b", "c"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fehler)).toEqual(["q2"]);
  });
  it("lehnt unbekannte Option ab", () => {
    expect(pruefeAntworten(fragen, { q1: "zzz" }).ok).toBe(false);
  });
  it("akzeptiert Sonstiges mit Text, nicht ohne", () => {
    const ok = pruefeAntworten(fragen, { q1: { option: "sonstiges", sonstiges: "Etwas" } });
    expect(ok).toEqual({ ok: true, antworten: { q1: { option: "sonstiges", sonstiges: "Etwas" } } });
    expect(pruefeAntworten(fragen, { q1: { option: "sonstiges", sonstiges: " " } }).ok).toBe(false);
  });
  it("verwirft unbekannte Schlüssel und Abschnittsantworten", () => {
    const r = pruefeAntworten(fragen, { q1: "a", x: 1, ab: "hi" });
    expect(r).toEqual({ ok: true, antworten: { q1: "a" } });
  });
  it("prüft Zahl, Datum, Skala", () => {
    expect(pruefeAntworten(fragen, { q1: "a", q5: 11 }).ok).toBe(false);
    expect(pruefeAntworten(fragen, { q1: "a", q6: "2026-02-30" }).ok).toBe(false);
    expect(pruefeAntworten(fragen, { q1: "a", q6: "2026-02-28", q3: 6 }).ok).toBe(false);
    expect(pruefeAntworten(fragen, { q1: "a", q6: "2026-02-28", q3: 5, q5: 3 }).ok).toBe(true);
  });
  it("lehnt Nicht-Objekte ab", () => {
    expect(pruefeAntworten(fragen, null).ok).toBe(false);
  });
});

describe("strukturSignatur", () => {
  it("bleibt bei Textänderung gleich, ändert sich bei neuer Option", () => {
    const text = fragen.map((f) => ({ ...f, titel: "anders" }));
    expect(strukturSignatur(text)).toBe(strukturSignatur(fragen));
    const neu = fragen.map((f) =>
      f.id === "q1" ? { ...f, optionen: [...opt, { id: "d", text: "D" }] } : f,
    );
    expect(strukturSignatur(neu)).not.toBe(strukturSignatur(fragen));
  });
});

describe("fragenSchema", () => {
  it("akzeptiert gültige Fragen und lehnt zu lange Texte ab", () => {
    expect(fragenSchema.safeParse(fragen).success).toBe(true);
    expect(fragenSchema.safeParse([{ ...fragen[0], titel: "x".repeat(501) }]).success).toBe(false);
  });
});

describe("werteAus", () => {
  it("berechnet das Skala-Mittel", () => {
    const [, , s] = werteAus(fragen, [{ q3: 1 }, { q3: 2 }, { q3: 3 }]);
    expect(s).toMatchObject({ frageId: "q3", anzahl: 3, mittel: 2 });
  });
  it("zählt Optionen und Sonstiges", () => {
    const [e] = werteAus(fragen, [{ q1: "a" }, { q1: "a" }, { q1: { option: "sonstiges", sonstiges: "x" } }]);
    expect("verteilung" in e && e.verteilung).toEqual([
      { label: "A", anzahl: 2 },
      { label: "B", anzahl: 0 },
      { label: "C", anzahl: 0 },
      { label: "Sonstiges", anzahl: 1 },
    ]);
  });
  it("Freitext-Reihenfolge ist unabhängig von der Eingangsreihenfolge", () => {
    const a = [{ q4: "eins" }, { q4: "zwei" }, { q4: "drei" }, { q4: "vier" }];
    const t = (x: typeof a) => {
      const r = werteAus(fragen, x).find((w) => w.frageId === "q4");
      return r && "texte" in r ? r.texte : [];
    };
    expect(t(a)).toEqual(t([...a].reverse()));
    expect(t(a)).toHaveLength(4);
  });
  it("berechnet min/median/max für Zahlen", () => {
    const r = werteAus(fragen, [{ q5: 1 }, { q5: 9 }, { q5: 4 }, { q5: 6 }]).find((w) => w.frageId === "q5");
    expect(r).toMatchObject({ min: 1, median: 5, max: 9 });
  });
});
