import { describe, expect, it } from "vitest";
import {
  aehnlich, leereErfassung, offen, plane, vergleich, vorschlaege,
  type Erfassung, type ZzArtikel, type ZzPosition,
} from "./zaehlzettel";

const ARTIKEL: ZzArtikel[] = [
  { id: "vbp-m", name: "Verbandpäckchen mittel", einheit: "Stk.", kategorie: "Verband" },
  { id: "vbp-g", name: "Verbandpäckchen groß", einheit: "Stk.", kategorie: "Verband" },
  { id: "guedel-3", name: "Guedeltubus Gr. 3", einheit: "Stk.", kategorie: "Atemweg" },
  { id: "guedel-4", name: "Guedeltubus Gr. 4", einheit: "Stk.", kategorie: "Atemweg" },
  { id: "o2-maske", name: "Sauerstoffmaske Erwachsene", einheit: "Stk.", kategorie: "Atemweg" },
  { id: "rettd", name: "Rettungsdecke", einheit: "Stk.", kategorie: "Wärme" },
  { id: "schere", name: "Kleiderschere", einheit: "Stk.", kategorie: null },
];
const NACH_ID = new Map(ARTIKEL.map((a) => [a.id, a]));

const pos = (id: string, artikelId: string, fachLabel: string, soll: number): ZzPosition => ({ id, artikelId, fachLabel, soll });

function erfassung(zeilen: [string | null, string, number][], mehr: Partial<Erfassung> = {}): Erfassung {
  return {
    ...leereErfassung(),
    zeilen: zeilen.map(([artikelId, text, anzahl], i) => ({ id: `z${i}`, artikelId, text, anzahl })),
    ...mehr,
  };
}

describe("aehnlich und vorschlaege", () => {
  it("findet Kürzel vom Zettel", () => {
    expect(aehnlich("Verbandpäckchen m", "Verbandpäckchen mittel")).toBeGreaterThan(0.9);
    expect(aehnlich("O2 Maske", "Sauerstoffmaske Erwachsene")).toBeGreaterThan(0.6);
  });

  it("hält Größen auseinander", () => {
    expect(aehnlich("Guedel 3", "Guedeltubus Gr. 3")).toBeGreaterThan(aehnlich("Guedel 3", "Guedeltubus Gr. 4"));
  });

  it("stellt Artikel der Einheit nach vorn und schweigt unter zwei Zeichen", () => {
    expect(vorschlaege("v", ARTIKEL, new Set(), new Set())).toEqual([]);
    const v = vorschlaege("verbandp", ARTIKEL, new Set(["vbp-g"]), new Set());
    expect(v[0]).toMatchObject({ artikelId: "vbp-g", aufFahrzeug: true });
    expect(v.map((x) => x.artikelId)).toContain("vbp-m");
  });
});

describe("vergleich", () => {
  const soll = [pos("p1", "vbp-m", "1", 6), pos("p2", "rettd", "2", 2), pos("p3", "rettd", "5", 4), pos("p4", "schere", "1", 1)];

  it("summiert je Artikel über Zeilen und Fächer", () => {
    const f = vergleich(erfassung([["rettd", "", 4], ["rettd", "", 2], ["vbp-m", "", 8]]), soll);
    expect(f.find((x) => x.art === "stimmt" && x.artikelId === "rettd")).toBeTruthy();
    expect(f.find((x) => x.art === "anders")).toMatchObject({ artikelId: "vbp-m", gezaehlt: 8, soll: 6 });
    expect(f.find((x) => x.art === "nicht")).toMatchObject({ artikelId: "schere" });
  });

  it("sortiert Fremdes in „neu“ und „fehlt“, eine 0 in „nicht gezählt“", () => {
    const f = vergleich(erfassung([[null, "wärmepack ", 1], [null, "Wärmepack", 2], ["guedel-3", "", 1], ["vbp-m", "", 0]]), soll);
    expect(f.filter((x) => x.art === "neu")).toEqual([{ art: "neu", key: "x:waermepack", text: "Wärmepack", gezaehlt: 3 }]);
    expect(f.find((x) => x.art === "fehlt")).toMatchObject({ artikelId: "guedel-3", gezaehlt: 1 });
    expect(f.filter((x) => x.art === "nicht").map((x) => x.artikelId).sort()).toEqual(["rettd", "schere", "vbp-m"]);
  });

  it("ordnet ein neues Wort über „Gibt es schon als …“ einem Artikel zu", () => {
    const f = vergleich(erfassung([[null, "Alu-Decke", 6]], { zuordnung: { "alu decke": "rettd" } }), soll);
    expect(f.find((x) => x.art === "stimmt")).toMatchObject({ artikelId: "rettd", gezaehlt: 6 });
    expect(f.some((x) => x.art === "neu")).toBe(false);
  });
});

describe("plane", () => {
  const soll = [pos("p1", "vbp-m", "1", 6), pos("p2", "rettd", "2", 2), pos("p3", "rettd", "5", 4), pos("p4", "schere", "1", 1)];

  it("ändert das Soll im Fach mit dem größten Soll, wenn nichts gewählt ist", () => {
    const e = erfassung([["rettd", "", 8]]);
    e.wahl = { "a:rettd": "ja" };
    const [g] = plane(e, vergleich(e, soll), NACH_ID);
    expect(g).toMatchObject({
      satz: "Soll von Rettungsdecke in Fach 5 auf 6 ändern (bisher 4)",
      aenderungen: [{ art: "soll", sollPositionId: "p3", soll: 6 }],
      fehlt: null,
    });
  });

  it("legt die ganze Zählung ins gewählte Fach und streicht die übrigen, wenn das Fach nicht reicht", () => {
    const e = erfassung([["rettd", "", 1]]);
    e.wahl = { "a:rettd": "ja" };
    e.ziel = { "a:rettd": "p2" };
    const [g] = plane(e, vergleich(e, soll), NACH_ID);
    expect(g!.aenderungen).toEqual([
      { art: "soll", sollPositionId: "p2", soll: 1 },
      { art: "streichen", sollPositionId: "p3" },
    ]);
    expect(g!.satz).toBe("Soll von Rettungsdecke in Fach 2 auf 1 ändern (bisher 2), aus Fach 5 streichen");
  });

  it("streicht, nimmt auf und legt an; „nein“ plant nichts", () => {
    const e = erfassung([[null, "Wärmepack", 2], ["guedel-3", "", 1], ["vbp-m", "", 9], ["rettd", "", 6]]);
    e.wahl = { "x:waermepack": "ja", "f:guedel-3": "ja", "n:schere": "ja", "a:vbp-m": "nein" };
    e.ziel = { "f:guedel-3": "3", "x:waermepack": "4" };
    e.neu = { "x:waermepack": { name: "Wärmepack klein", einheit: "Stk.", kategorie: "Wärme" } };
    const geplant = plane(e, vergleich(e, soll), NACH_ID);
    expect(geplant.flatMap((g) => g.aenderungen)).toEqual([
      { art: "anlegen", name: "Wärmepack klein", einheit: "Stk.", kategorie: "Wärme", fachLabel: "4", soll: 2 },
      { art: "streichen", sollPositionId: "p4" },
      { art: "aufnehmen", artikelId: "guedel-3", fachLabel: "3", soll: 1 },
    ]);
    expect(geplant.every((g) => g.fehlt === null)).toBe(true);
  });

  it("meldet ein fehlendes Fach statt einer Änderung", () => {
    const e = erfassung([["guedel-3", "", 1]]);
    e.wahl = { "f:guedel-3": "ja" };
    const [g] = plane(e, vergleich(e, soll), NACH_ID);
    expect(g).toMatchObject({ fehlt: "Das Fach fehlt.", aenderungen: [] });
  });

  it("zählt offene Fälle ohne die stimmenden", () => {
    const e = erfassung([["rettd", "", 6], ["vbp-m", "", 7]]);
    e.wahl = { "a:vbp-m": "nein" };
    expect(offen(e, vergleich(e, soll))).toBe(1); // nur die nicht gezählte Schere
  });
});
