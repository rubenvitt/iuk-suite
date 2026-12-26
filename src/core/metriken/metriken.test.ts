import { describe, expect, it } from "vitest";
import { alsPrometheusText, zaehle } from ".";

describe("alsPrometheusText", () => {
  it("schreibt HELP, TYPE und Zeilen mit sortierten, maskierten Labels", () => {
    const text = alsPrometheusText([
      { name: "x_total", hilfe: "Zähler", typ: "counter", werte: [{ labels: { b: 'a"b\\c', a: "1" }, wert: 3 }] },
      { name: "y", hilfe: "ohne Labels", typ: "gauge", werte: [{ labels: {}, wert: 1.5 }] },
    ]);
    expect(text).toBe(
      '# HELP x_total Zähler\n# TYPE x_total counter\nx_total{a="1",b="a\\"b\\\\c"} 3\n'
      + "# HELP y ohne Labels\n# TYPE y gauge\ny 1.5\n",
    );
  });

  it("legt gleiche Labels zusammen statt eine doppelte Zeile zu liefern", () => {
    const text = alsPrometheusText([
      { name: "z", hilfe: "h", typ: "gauge", werte: [{ labels: { o: "RTW 1" }, wert: 1 }] },
      { name: "z", hilfe: "h", typ: "gauge", werte: [{ labels: { o: "RTW 1" }, wert: 2 }] },
    ]);
    expect(text.match(/^z\{/gm)).toHaveLength(1);
    expect(text).toContain('z{o="RTW 1"} 3');
  });

  it("weist ungültige Namen und Labels ab", () => {
    expect(() => alsPrometheusText([{ name: "1x", hilfe: "", typ: "gauge", werte: [] }])).toThrow();
    expect(() => alsPrometheusText([{ name: "x", hilfe: "", typ: "gauge", werte: [{ labels: { "a-b": "" }, wert: 1 }] }])).toThrow();
    expect(() => alsPrometheusText([
      { name: "x", hilfe: "", typ: "gauge", werte: [] },
      { name: "x", hilfe: "", typ: "counter", werte: [] },
    ])).toThrow();
  });
});

describe("zaehle", () => {
  it("zählt je Labelsatz, unabhängig von der Reihenfolge der Schlüssel", () => {
    const werte = zaehle([{ a: "1", b: "2" }, { b: "2", a: "1" }, { a: "3", b: "2" }], (z) => z);
    expect(werte).toEqual([{ labels: { a: "1", b: "2" }, wert: 2 }, { labels: { a: "3", b: "2" }, wert: 1 }]);
  });
});
