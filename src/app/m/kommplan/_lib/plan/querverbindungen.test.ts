import { describe, expect, it } from "vitest";
import { baue } from "../beispiele/bau";
import { blendeAus } from "./ausblenden";
import { loescheLeereZeile } from "./gliederung";
import { loescheStelle } from "./operationen";
import { GRENZE, leseInhalt, type PlanInhalt } from "./schema";
import { istReserve, loescheVerbindung, querverbindungenVon, trenneQuer, verbindeQuer } from "./verbindungen";

const START = baue({
  verbindungen: [{ id: "v1", art: "tmo", bezeichnung: "K_UE_2" }, { id: "v2", art: "telefon", bezeichnung: "Draht" }],
  stellen: [{ id: "l", titel: "Leitstelle" }, { id: "e", titel: "EAL", eltern: "l" }, { id: "t", titel: "", eltern: "e" }],
});
const Q = { von: "t", nach: "l", verbindungId: "v1" };
const plan = verbindeQuer(START, Q);

describe("Querverbindungen", () => {
  it("ein Plan ohne das Feld bleibt beim Lesen unverändert", () => {
    expect(leseInhalt(JSON.parse(JSON.stringify(START)))).toEqual({ ok: true, inhalt: START });
    expect(START).not.toHaveProperty("querverbindungen");
  });
  it("gilt an beiden Enden und zählt als Nutzung der Verbindung", () => {
    expect(querverbindungenVon(plan, "l")).toEqual([{ quer: Q, gegen: "t" }]);
    expect(querverbindungenVon(plan, "t")).toEqual([{ quer: Q, gegen: "l" }]);
    expect(istReserve(plan, "v1")).toBe(false);
    expect(() => loescheVerbindung(plan, "v1")).toThrow(/wird noch benutzt/);
    expect(trenneQuer(plan, Q).querverbindungen).toEqual([]);
  });
  it("dasselbe Paar nur einmal je Verbindung, auch andersherum; nie mit sich selbst oder ins Leere", () => {
    expect(() => verbindeQuer(plan, { von: "l", nach: "t", verbindungId: "v1" })).toThrow(/schon so verbunden/);
    expect(verbindeQuer(plan, { von: "l", nach: "t", verbindungId: "v2" }).querverbindungen).toHaveLength(2);
    expect(() => verbindeQuer(plan, { ...Q, nach: "t" })).toThrow(/mit sich selbst/);
    expect(() => verbindeQuer(plan, { ...Q, nach: "weg" })).toThrow(/existiert nicht/);
  });
  it("nimmt auch aus einer Datei oder einem Aufruf höchstens so viele an, wie die Wegsuche trägt", () => {
    const viele = (zahl: number) => ({
      ...START,
      verbindungen: Array.from({ length: zahl }, (_, i) => ({ id: `w${i}`, art: "tmo", bezeichnung: `K ${i}` })),
      querverbindungen: Array.from({ length: zahl }, (_, i) => ({ von: "t", nach: "l", verbindungId: `w${i}` })),
    });
    expect(leseInhalt(viele(GRENZE.querverbindungen)).ok).toBe(true);
    expect(leseInhalt(viele(GRENZE.querverbindungen + 1))).toMatchObject({ ok: false });
  });
  it("verschwindet mit ihrer Stelle — beim Löschen einer Elternstelle und in der Druckauswahl", () => {
    expect(loescheStelle(plan, "e").inhalt.querverbindungen).toEqual([]);
    const druck: PlanInhalt = blendeAus(plan, ["t"]);
    expect(druck.querverbindungen).toEqual([]);
    expect(plan.querverbindungen).toEqual([Q]);
  });
  it("eine titellose Zeile mit Querverbindung gilt nicht als leer", () => {
    expect(() => loescheLeereZeile(plan, "t")).toThrow(/andere Angaben/);
  });
});
