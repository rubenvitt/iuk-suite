import { describe, expect, it } from "vitest";
import { pruefeAntworten } from "./antworten";
import { werteAus } from "./auswertung";
import { mischeStabil } from "../mischen";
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

describe("weitere Prüfungen", () => {
  it("erzwingt min bei mehrfach, wenn beantwortet", () => {
    const f: Frage[] = [{ id: "m", art: "mehrfach", titel: "M", pflicht: false, optionen: opt, min: 2 }];
    expect(pruefeAntworten(f, { m: ["a"] }).ok).toBe(false);
    expect(pruefeAntworten(f, { m: ["a", "b"] }).ok).toBe(true);
  });
  it("lehnt zu langen Kurztext ab", () => {
    const f: Frage[] = [{ id: "k", art: "kurztext", titel: "K", pflicht: false }];
    expect(pruefeAntworten(f, { k: "x".repeat(201) }).ok).toBe(false);
    expect(pruefeAntworten(f, { k: "x".repeat(200) }).ok).toBe(true);
  });
  it("lehnt Sonstiges ohne sonstiges-Freigabe ab", () => {
    const f: Frage[] = [{ id: "e", art: "einfach", titel: "E", pflicht: false, optionen: opt }];
    expect(pruefeAntworten(f, { e: { option: "sonstiges", sonstiges: "x" } }).ok).toBe(false);
  });
  it("Signatur ist reihenfolgeunabhängig", () => {
    const umgestellt = [...fragen].reverse().map((f) => (f.optionen ? { ...f, optionen: [...f.optionen].reverse() } : f));
    expect(strukturSignatur(umgestellt)).toBe(strukturSignatur(fragen));
  });
});

describe("fragenSchema", () => {
  it("lehnt reservierte Kennungen ab", () => {
    for (const id of ["__proto__", "constructor", "prototype"]) {
      expect(fragenSchema.safeParse([{ id, art: "kurztext", titel: "t", pflicht: false }]).success).toBe(false);
    }
    for (const id of ["sonstiges", "__proto__"]) {
      expect(
        fragenSchema.safeParse([{ id: "q", art: "einfach", titel: "t", pflicht: false, optionen: [{ id, text: "x" }] }]).success,
      ).toBe(false);
    }
  });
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
  it("zählt gleichlautende Optionen getrennt und Sonstiges als eigene Zeile", () => {
    const f: Frage[] = [
      { id: "x", art: "einfach", titel: "X", pflicht: false, sonstiges: true,
        optionen: [{ id: "o1", text: "Gleich" }, { id: "o2", text: "Gleich" }, { id: "o3", text: "Sonstiges" }] },
    ];
    const [e] = werteAus(f, [{ x: "o1" }, { x: "o2" }, { x: "o2" }, { x: { option: "sonstiges", sonstiges: "frei" } }]);
    expect("verteilung" in e && e.verteilung).toEqual([
      { label: "Gleich", anzahl: 1 },
      { label: "Gleich", anzahl: 2 },
      { label: "Sonstiges", anzahl: 0 },
      { label: "Sonstiges", anzahl: 1 },
    ]);
    expect("sonstigesTexte" in e && e.sonstigesTexte).toEqual(["frei"]);
  });
  it("sortiert die Datumsverteilung und wertet janein aus", () => {
    const r = werteAus(fragen, [{ q6: "2026-03-01" }, { q6: "2026-01-02" }]).find((w) => w.frageId === "q6");
    expect("verteilung" in (r ?? {}) && r && "verteilung" in r && r.verteilung.map((v) => v.label)).toEqual(["2026-01-02", "2026-03-01"]);
    const j: Frage[] = [{ id: "j", art: "janein", titel: "J", pflicht: false }];
    expect(pruefeAntworten(j, { j: false })).toEqual({ ok: true, antworten: { j: false } });
    const [w] = werteAus(j, [{ j: true }, { j: false }, { j: true }]);
    expect("verteilung" in w && w.verteilung).toEqual([{ label: "Ja", anzahl: 2 }, { label: "Nein", anzahl: 1 }]);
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
  it("Freitexte und Sonstiges kommen wirklich gemischt, nicht in Eingangs- oder Sortierreihenfolge", () => {
    const texte = ["anna", "berta", "carla", "dora", "emil", "fritz", "gerda", "hans"];
    const roh = werteAus(fragen, texte.map((q4) => ({ q4 }))).find((w) => w.frageId === "q4");
    const gemischt = roh && "texte" in roh ? roh.texte : [];
    expect(gemischt).toEqual(mischeStabil(texte, (s) => s));
    expect([...gemischt].sort()).toEqual(texte);
    // Gegenprobe: die Mischung ist tatsächlich eine Umordnung (bei acht Einträgen nie zufällig die Eingabe).
    expect(gemischt).not.toEqual(texte);
    expect(gemischt).not.toEqual([...texte].reverse());

    const frei = ["rot", "grün", "blau", "gelb", "lila", "braun"];
    const [e] = werteAus(fragen, frei.map((s) => ({ q1: { option: "sonstiges", sonstiges: s } })));
    expect("sonstigesTexte" in e && e.sonstigesTexte).toEqual(mischeStabil(frei, (s) => s));
    expect("sonstigesTexte" in e && e.sonstigesTexte).not.toEqual(frei);
  });
  it("eine umbenannte Option behält ihre Zählung (gezählt wird nach ID, die Beschriftung ist neu)", () => {
    const umbenannt: Frage[] = [{ ...fragen[0], optionen: [{ id: "a", text: "Alpha neu" }, ...opt.slice(1)] }];
    const antworten = [{ q1: "a" }, { q1: "a" }, { q1: "b" }];
    const [vorher] = werteAus([fragen[0]], antworten);
    const [nachher] = werteAus(umbenannt, antworten);
    const zahlen = (a: typeof vorher) => ("verteilung" in a ? a.verteilung.map((v) => v.anzahl) : []);
    expect(zahlen(nachher)).toEqual(zahlen(vorher));
    expect("verteilung" in nachher && nachher.verteilung.map((v) => v.label)).toEqual(["Alpha neu", "B", "C", "Sonstiges"]);
    expect("verteilung" in nachher && nachher.verteilung[0]).toEqual({ label: "Alpha neu", anzahl: 2 });
  });
  it("berechnet min/median/max für Zahlen", () => {
    const r = werteAus(fragen, [{ q5: 1 }, { q5: 9 }, { q5: 4 }, { q5: 6 }]).find((w) => w.frageId === "q5");
    expect(r).toMatchObject({ min: 1, median: 5, max: 9 });
  });
});
