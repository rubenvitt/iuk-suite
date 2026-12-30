import { describe, expect, it } from "vitest";
import { leseTeile, planEingabe, schneideZu, type PlanTeil } from "./regeln";
import { aufschlag, aufWand, ausVorlage, drehe, dreheTuer, dupliziere, fangeGriff, fangeOrt, fangePunkt, inhaltVon, neuesTeil, plaetzeHoechstens, tuerStellung, zieheWand, zwischenEcken } from "./zeichnen";

const teil = (id: string, art: PlanTeil["art"], x: number, y: number, breite: number, laenge: number, name = ""): PlanTeil => ({ id, art, name, x, y, breite, laenge, hoehe: null, fahrzeugId: null });
const HALLE = teil("h", "halle", 0, 0, 1000, 800);
const LAGER = teil("r", "raum", 1000, 0, 400, 800);

describe("Einrasten", () => {
  it("Kante an Kante und Mitte auf Mitte, sonst auf 10 cm", () => {
    const { r, linien } = fangeOrt({ x: 1007, y: 253, breite: 300, laenge: 300 }, [HALLE], 12);
    expect(r).toMatchObject({ x: 1000, y: 250 });
    expect(linien).toEqual([{ achse: "x", wert: 1000, von: 0, bis: 800 }, { achse: "y", wert: 400, von: 0, bis: 1300 }]);
    expect(fangeOrt({ x: 533, y: 144, breite: 300, laenge: 100 }, [HALLE], 12)).toEqual({ r: { x: 530, y: 140, breite: 300, laenge: 100 }, linien: [] });
    expect(fangePunkt({ x: 996, y: 404 }, [HALLE], 12)).toEqual({ x: 1000, y: 400 });
  });
  it("ein Griff bewegt nur seine Kante und nie über die andere hinaus", () => {
    const t = { x: 1200, y: 100, breite: 200, laenge: 200 };
    expect(fangeGriff(t, "w", { x: 1005, y: 999 }, [HALLE], 12)).toMatchObject({ r: { x: 1000, y: 100, breite: 400, laenge: 200 }, linien: [{ achse: "x", wert: 1000 }] });
    expect(fangeGriff(t, "so", { x: 1503, y: 512 }, [], 12).r).toEqual({ x: 1200, y: 100, breite: 300, laenge: 410 });
    expect(fangeGriff(t, "no", { x: 0, y: 5000 }, [], 12).r).toEqual({ x: 1200, y: 280, breite: 20, laenge: 20 });
  });
  it("aufziehen geht in jede Richtung", () => {
    expect(zwischenEcken({ x: 500, y: 100 }, { x: 200, y: 400 })).toEqual({ x: 200, y: 100, breite: 300, laenge: 300 });
  });
});

describe("Tore, Türen, Fenster", () => {
  it("setzen sich auf die nächste Wand, quer oder längs, und bleiben auf ihr", () => {
    expect(aufWand({ x: 300, y: 760 }, 400, [HALLE], 12)).toEqual({ x: 100, y: 785, breite: 400, laenge: 30 });
    expect(aufWand({ x: 20, y: 790 }, 100, [HALLE], 12)).toEqual({ x: 0, y: 785, breite: 100, laenge: 30 });
    expect(aufWand({ x: 1010, y: 300 }, 100, [HALLE], 12)).toEqual({ x: 985, y: 250, breite: 30, laenge: 100 });
    expect(aufWand({ x: 1, y: 1 }, 100, [], 12)).toBeNull();
  });
  it("vor einem Stellplatz rastet das Tor auf dessen Mitte ein", () => {
    expect(aufWand({ x: 318, y: 800 }, 400, [HALLE, teil("p", "platz", 110, 50, 400, 700)], 12)).toMatchObject({ x: 110 });
  });
  it("die Tür schlägt in den Raum auf, sonst in die Halle", () => {
    expect(aufschlag({ x: 985, y: 300, breite: 30, laenge: 100 }, [HALLE, LAGER])).toBe("o");
    expect(aufschlag({ x: 985, y: 300, breite: 30, laenge: 100 }, [HALLE])).toBe("w");
    expect(aufschlag({ x: 300, y: 785, breite: 100, laenge: 30 }, [HALLE])).toBe("n");
  });
  it("eine Tür hat vier Stellungen; nach draußen reicht die Fläche für ihren Bogen", () => {
    let t = teil("d", "tuer", 300, 785, 100, 30);
    const reihe = [0, 1, 2, 3, 4].map(() => { const st = tuerStellung(t, [HALLE]); t = dreheTuer(t); return `${st.seite}${st.anderesEnde ? "'" : ""}`; });
    expect(reihe).toEqual(["n", "n'", "s", "s'", "n"]);
    expect(schneideZu([HALLE, teil("d", "tuer", 300, 785, 100, 30)]).laenge).toBe(935);
    expect(schneideZu([HALLE, { ...teil("d", "tuer", 300, 785, 100, 30), drehung: 2 }]).laenge).toBe(1035);
  });
  it("gespeichert wird die Drehung nur an der Tür, ältere Pläne haben keine", () => {
    const gelesen = leseTeile([{ ...teil("d", "tuer", 300, 785, 100, 30), drehung: 3 }, { ...teil("t", "tor", 0, 785, 100, 30), drehung: 3 }, teil("d2", "tuer", 500, 785, 100, 30)]);
    expect(gelesen?.map((x) => x.drehung)).toEqual([3, undefined, undefined]);
  });
  it("ziehen mit der Wand mit, die anderen bleiben", () => {
    const unten = teil("t", "tor", 100, 785, 400, 30);
    const links = teil("d", "tuer", -15, 100, 30, 100);
    const neu = zieheWand(HALLE, { ...HALLE, laenge: 1000 }, [HALLE, unten, links]);
    expect(neu.map((t) => t.y)).toEqual([0, 985, 100]);
  });
});

describe("Teile", () => {
  it("was in der Halle steht, kommt mit; der Raum nebenan nicht", () => {
    const teile = [HALLE, LAGER, teil("p", "platz", 100, 50, 400, 700), teil("t", "tor", 100, 785, 400, 30), teil("p2", "platz", 1050, 50, 300, 700)];
    expect(inhaltVon(HALLE, teile)).toEqual(["p", "t"]);
    expect(inhaltVon(teile[2], teile)).toEqual([]);
  });
  it("Namen zählen weiter; dupliziert wird auf die nächste freie Seite in der Halle", () => {
    const p1 = { ...teil("p1", "platz", 50, 50, 300, 700, "Platz 1"), fahrzeugId: "a" };
    expect(neuesTeil("n", "platz", { x: 0.4, y: 0, breite: 400, laenge: 700 }, [{ ...p1, name: "Platz 2" }])).toMatchObject({ name: "Platz 3", x: 0 });
    const p2 = dupliziere("p2", p1, [HALLE, p1]);
    expect(p2).toMatchObject({ id: "p2", name: "Platz 2", x: 380, y: 50, fahrzeugId: null });
    const p3 = dupliziere("p3", p2, [HALLE, p1, p2]);
    expect(p3).toMatchObject({ name: "Platz 3", x: 710 });
    expect(drehe(teil("x", "platz", 0, 0, 400, 700))).toMatchObject({ x: -150, y: 150, breite: 700, laenge: 400 });
  });
  it("die Vorlage stellt Plätze nebeneinander in die Halle, vor jeden ein Tor, und lässt sich speichern", () => {
    let n = 0;
    const teile = ausVorlage({ breite: 2000, laenge: 1200, plaetze: 4, tore: true }, () => `v${++n}`);
    expect(teile.filter((t) => t.art === "platz").map((t) => [t.x, t.breite])).toEqual([[48, 450], [533, 450], [1018, 450], [1503, 450]]);
    expect(teile.filter((t) => t.art === "tor")).toHaveLength(4);
    expect(planEingabe.safeParse({ standort: "Uelzen", name: "Halle 1", stand: 0, teile }).success).toBe(true);
    expect(plaetzeHoechstens(300)).toBe(0);
    expect(ausVorlage({ breite: 300, laenge: 300, plaetze: 9, tore: true }, () => `v${++n}`)).toHaveLength(1);
  });
});
