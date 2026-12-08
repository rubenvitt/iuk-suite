import { afterEach, describe, expect, it, vi } from "vitest";
import { zaehle, type Ergebnis } from "./auszaehlung";
import { bildText, zeichneErgebnisbild, type BildWahl } from "./bild";

/** Breite und Höhe aus dem IHDR-Block eines PNG. */
async function masse(r: Response): Promise<{ kopf: number[]; breite: number; hoehe: number }> {
  const b = new Uint8Array(await r.arrayBuffer());
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { kopf: Array.from(b.slice(0, 8)), breite: dv.getUint32(16), hoehe: dv.getUint32(20) };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const kandidaten = [
  { id: "a", name: "Ärne Öztürk", zusatz: "Gruppe Süd" },
  { id: "b", name: "Zoë Weiß", zusatz: null },
  { id: "c", name: "Ben Müller-Lüdenscheidt", zusatz: null },
];
const WAHL: BildWahl = { titel: "Wahl der Jugendsprecher:in — Bereitschaft Nord", art: "auswahl", plaetze: 1, kandidaten, ausgegeben: 20 };
const rahmen = { art: "auswahl" as const, kandidatenIds: ["a", "b", "c"], plaetze: 1 };
const ERGEBNIS: Ergebnis = zaehle(
  [
    { art: "auswahl", gewaehlt: ["a"] },
    { art: "auswahl", gewaehlt: ["a"] },
    { art: "auswahl", gewaehlt: ["b"] },
    { art: "auswahl", enthaltung: true },
  ],
  rahmen,
  1,
);

afterEach(() => vi.restoreAllMocks());

describe("zeichneErgebnisbild", () => {
  it("Hochformat 1080 × 1350 als PNG", async () => {
    const r = await zeichneErgebnisbild(WAHL, ERGEBNIS, "hoch");
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(await masse(r)).toEqual({ kopf: PNG, breite: 1080, hoehe: 1350 });
  }, 30_000);

  it("Querformat 1200 × 630", async () => {
    expect(await masse(await zeichneErgebnisbild(WAHL, ERGEBNIS, "quer"))).toEqual({ kopf: PNG, breite: 1200, hoehe: 630 });
  }, 30_000);

  it("Umlaute, ß und Gedankenstrich kommen aus der mitgelieferten Schrift — kein Abruf aus dem Netz", async () => {
    const abruf = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("kein Netz im Test"));
    const gleich = zaehle([{ art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["b"] }], rahmen);
    expect(gleich.gleichstand).toBe(true);
    const r = await zeichneErgebnisbild(WAHL, gleich, "hoch");
    expect((await masse(r)).breite).toBe(1080);
    expect(abruf).not.toHaveBeenCalled();
  }, 30_000);

  it("echte Namen bleiben vollständig: Ș/ț, ễ, zerlegtes Zoë, Kyrillisch, Griechisch — ohne Abruf", async () => {
    const abruf = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("kein Netz im Test"));
    const zerlegt = "Zoe\u0308 Mu\u0308ller";
    expect(zerlegt).not.toBe("Zoë Müller");
    for (const [roh, soll] of [
      ["Ștefan Mițu", "Ștefan Mițu"],
      ["Nguyễn Văn An", "Nguyễn Văn An"],
      [zerlegt, "Zoë Müller"],
      ["Анна Петрова", "Анна Петрова"],
      ["Γιώργος Παπαδόπουλος", "Γιώργος Παπαδόπουλος"],
      ["Łukasz Żółć", "Łukasz Żółć"],
    ]) expect(bildText(roh)).toBe(soll);
    const namen = { ...WAHL, titel: "Wahl — Ștefan, Nguyễn, Анна", kandidaten: [
      { id: "a", name: "Ștefan Mițu", zusatz: "Gruppe Süd" },
      { id: "b", name: zerlegt, zusatz: null },
      { id: "c", name: "Анна Петрова", zusatz: "Γ-Zug" },
    ] };
    for (const format of ["hoch", "quer"] as const) {
      expect((await masse(await zeichneErgebnisbild(namen, ERGEBNIS, format))).kopf).toEqual(PNG);
    }
    expect(abruf).not.toHaveBeenCalled();
  }, 30_000);

  it("was die Schrift nicht hat: Grundbuchstabe oder sichtbarer Platzhalter, nie leer — und kein Abruf", async () => {
    const abruf = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("kein Netz im Test"));
    expect(bildText("🎉")).toBe("?");
    expect(bildText("Wahl 🎉 2027")).toBe("Wahl ? 2027");
    expect(bildText("   ")).toBe("?");
    expect(bildText("ｗｉｄｅ")).toBe("wide");
    const r = await zeichneErgebnisbild({ ...WAHL, titel: "🎉✓日本", kandidaten: [{ id: "a", name: "👍🏽", zusatz: "✓" }, ...kandidaten.slice(1)] }, ERGEBNIS, "hoch");
    expect((await masse(r)).kopf).toEqual(PNG);
    expect(abruf).not.toHaveBeenCalled();
  }, 30_000);

  it("20 Personen, Einzelwahl, beide Formate", async () => {
    const viele = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, name: `Kandidat Nummer ${i + 1} Ä`, zusatz: i % 2 ? "Zusatz" : null }));
    const r = { art: "einzeln" as const, kandidatenIds: viele.map((k) => k.id), plaetze: 20 };
    const e = zaehle([{ art: "einzeln", je: Object.fromEntries(viele.map((k, i) => [k.id, i % 3 === 0 ? "nein" : "ja"])) }], r);
    for (const format of ["hoch", "quer"] as const) {
      const bild = await zeichneErgebnisbild({ ...WAHL, art: "einzeln", plaetze: 20, kandidaten: viele }, e, format);
      expect((await masse(bild)).kopf).toEqual(PNG);
    }
  }, 60_000);
});
