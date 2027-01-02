import { afterEach, describe, expect, it, vi } from "vitest";
import { baue } from "../beispiele/bau";
import { baueBaum } from "../plan/baum";
import { offeneSchnitte, teileAuf } from "./papier";
import { pruefeAlles, pruefeQrAbstand } from "./pruefung";
import { fuehreQuerwege } from "./querwege";
import { zeichne } from "./zeichne";
import { mische, mitQuer, mulberry32, zufallsPlan } from "./zufall";

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);
const STAB_SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i);
const quer = baue({
  verbindungen: [{ id: "v1", art: "tmo", bezeichnung: "K_UE_2" }],
  stellen: [{ id: "l", titel: "Leitstelle" }, { id: "e", titel: "EAL", eltern: "l" }, { id: "t", titel: "Trupp", eltern: "e" }],
  querverbindungen: [{ von: "t", nach: "l", verbindungId: "v1" }],
});

describe("Querverbindungen in der Zeichnung", () => {
  it("steht als gestrichelter Weg mit Sechseck im Bild und in der Legende", () => {
    const z = zeichne(quer, "bildschirm");
    expect(z.linien.filter((l) => l.quer).length).toBeGreaterThan(0);
    expect(z.sechsecke.map((h) => h.netz)).toEqual(["t#kanal"]);
    expect(z.legende).toEqual([{ art: "tmo", text: "Digitalfunk TMO", reserve: false }]);
    expect(pruefeAlles(z, quer)).toEqual([]);
  });

  it("eingeklappt nennt die sichtbare Karte die Gegenstelle", () => {
    const z = zeichne(quer, "bildschirm", { eingeklappt: new Set(["e"]) });
    expect(z.linien.some((l) => l.quer)).toBe(false);
    expect(z.karten.find((k) => k.id === "l")?.querZeilen?.[0].zeilen.map((t) => t.text)).toEqual(["→ Trupp", "über K_UE_2 · Digitalfunk TMO"]);
    expect(pruefeAlles(z, quer)).toEqual([]);
  });

  it("die Maße stehen ohne Wegsuche fest — die Proben der Aufteilung messen dasselbe", () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const p = mitQuer(zufallsPlan(seed, { stellen: 25 }), seed, 5);
      const { breite, hoehe } = zeichne(p, "a4-quer");
      expect(zeichne(p, "a4-quer", { nurMasse: true })).toMatchObject({ breite, hoehe });
    }
  });

  it.each(SEEDS)("Seed %i: kein Weg durch oder dicht an einem Kasten, jeder kommt an — auch eingeklappt und umsortiert", (seed) => {
    const p = mitQuer(zufallsPlan(seed, { stellen: 8 + (seed % 36), mehrereWurzeln: seed % 7 === 0 }), seed, 1 + (seed % 6));
    const z = zeichne(p, "bildschirm");
    expect(pruefeAlles(z, p).map((b) => b.text)).toEqual([]);
    for (const l of z.linien) for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) expect(x >= 0 && x <= z.breite && y >= 0 && y <= z.hoehe).toBe(true);
    const gemischt = { ...p, stellen: mische(p.stellen, seed), querverbindungen: mische(p.querverbindungen!, seed) };
    expect(zeichne(gemischt, "bildschirm")).toEqual(z);
    const r = mulberry32(seed + 7), baum = baueBaum(p);
    const eingeklappt = new Set(p.stellen.filter((s) => baum.unter(s.id).length > 0 && r() < 0.3).map((s) => s.id));
    expect(pruefeAlles(zeichne(p, "bildschirm", { eingeklappt }), p).map((b) => b.text)).toEqual([]);
  });

  it.each(STAB_SEEDS)("Stab-Seed %i: jedes Druckblatt zeigt oder nennt jede Querverbindung", (seed) => {
    const p = mitQuer(zufallsPlan(seed, { stellen: 90, form: "stab" }), seed, 5);
    for (const b of teileAuf(p, "a4-quer", { qr: true })) {
      expect([...pruefeAlles(b.zeichnung, p), ...pruefeQrAbstand(b, "a4-quer")].map((x) => x.text)).toEqual([]);
      if (b.unterMindestschrift) expect(offeneSchnitte(p, b)).toEqual([]);
    }
  });
});

/** Der Aufwand hängt am Budget, nicht an der Zahl der Verbindungen: die Druck- und Token-Ansicht rechnet auf dem Server. */
describe("Aufwandsgrenze mit vielen Querverbindungen", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const zaehleFelder = () => {
    const felder: number[] = [];
    vi.stubGlobal("Int32Array", new Proxy(Int32Array, { construct: (T, [n]: [number]) => { felder.push(n); return new T(n); } }));
    return felder;
  };
  const gross = mitQuer(zufallsPlan(1003, { stellen: 120, form: "stab" }), 3, 50);

  it("die Felder der Suche entstehen einmal je Zeichnung, und jede Verbindung ist gezeichnet", () => {
    const felder = zaehleFelder();
    const z = zeichne(gross, "bildschirm");
    expect(gross.querverbindungen!.length).toBeGreaterThan(40);
    expect(felder).toHaveLength(1);
    expect(z.linien.filter((l) => l.quer === "ende")).toHaveLength(gross.querverbindungen!.length);
  });

  it("ist das Budget verbraucht, kommt ohne weitere Suche die gerade Linie", () => {
    const z = zeichne(gross, "bildschirm", { nurMasse: true });
    const auftraege = Array.from({ length: 50 }, (_, i) => ({ netz: `n${i}`, x: z.sechsecke[0].x, y: z.sechsecke[0].y, ziel: z.karten[i] }));
    const vorher = z.linien.length;
    fuehreQuerwege(z, z, auftraege, { zellen: 1_500_000, schritte: 0 });
    expect(z.linien.slice(vorher)).toHaveLength(50); // je EIN Stück: nichts gesucht, nichts still weggelassen
    expect(z.linien.slice(vorher).every((l) => l.quer === "ende")).toBe(true);
  });
});
