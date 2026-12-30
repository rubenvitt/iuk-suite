import { describe, expect, it } from "vitest";
import { geltende, pruefplan, type PruefartZeile } from "./pruefplan";

const KATALOG: PruefartZeile[] = [
  { id: "dguv", name: "Elektroprüfung", wer: "elektrofachkraft", monate: 12, stunden: null, position: 1 },
  { id: "mtk", name: "MTK", wer: "fachfirma", monate: 24, stunden: null, position: 0 },
  { id: "motor", name: "Motorwartung", wer: "fachfirma", monate: 12, stunden: 100, position: 2 },
];
const ohne = { monate: null, stunden: null };
const plan = (...l: (string | [string, number])[]) => l.map((x) => (typeof x === "string" ? { pruefartId: x, ...ohne } : { pruefartId: x[0], monate: x[1], stunden: null }));

describe("Prüfungen durch andere am Gerät (IDA-368, IDA-520)", () => {
  it("ohne Abweichung gilt, was der Plan hat, in der Reihenfolge des Katalogs", () => {
    expect(geltende(pruefplan(KATALOG, plan("dguv", "mtk"), [])).map((v) => v.id)).toEqual(["mtk", "dguv"]);
  });

  it("das Intervall kommt vom Gerät, sonst vom Plan, sonst aus dem Katalog", () => {
    const p = pruefplan(KATALOG, plan("mtk", ["dguv", 24], ["motor", 6]), [{ pruefartId: "motor", an: true, monate: 3, stunden: null }]);
    expect(geltende(p).map((v) => [v.id, v.monate, v.stunden])).toEqual([["mtk", 24, null], ["dguv", 24, null], ["motor", 3, null]]);
    expect(p.find((x) => x.pruefart.id === "motor")).toMatchObject({ takt: { monate: 6, stunden: null }, eigenes: { monate: 3, stunden: null } });
  });

  it("abgewählt, zusätzlich und eigenes Intervall", () => {
    const p = pruefplan(KATALOG, plan("mtk", "dguv"), [
      { pruefartId: "dguv", an: false, ...ohne },
      { pruefartId: "motor", an: true, monate: 24, stunden: null },
    ]);
    expect(p.map((x) => [x.pruefart.id, x.standard, x.an])).toEqual([["mtk", true, true], ["dguv", true, false], ["motor", false, true]]);
    // Das eigene Intervall ersetzt beide Werte: 24 Monate, nicht mehr nach Stunden.
    expect(geltende(p).find((v) => v.id === "motor")).toMatchObject({ monate: 24, stunden: null });
  });

  it("eine Abwahl ohne Standard und ein leeres eigenes Intervall ändern nichts", () => {
    const p = pruefplan(KATALOG, plan("mtk"), [{ pruefartId: "motor", an: false, ...ohne }, { pruefartId: "mtk", an: true, ...ohne }]);
    expect(p.map((x) => x.pruefart.id)).toEqual(["mtk"]);
    expect(p[0].eigenes).toBeNull();
  });
});
