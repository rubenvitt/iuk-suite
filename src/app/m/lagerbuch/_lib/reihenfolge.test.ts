import { describe, expect, it } from "vitest";
import { naechsteSortierung, verschiebe, vollstaendigeReihenfolge } from "./reihenfolge";

describe("vollstaendigeReihenfolge", () => {
  it("nimmt dieselben IDs in anderer Folge", () => {
    expect(vollstaendigeReihenfolge(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
  });
  it("lehnt fehlende, fremde und doppelte IDs ab", () => {
    expect(vollstaendigeReihenfolge(["a", "b"], ["a"])).toBe(false);
    expect(vollstaendigeReihenfolge(["a", "b"], ["a", "x"])).toBe(false);
    expect(vollstaendigeReihenfolge(["a", "b"], ["a", "a"])).toBe(false);
  });
});

describe("naechsteSortierung", () => {
  it("beginnt bei 1 und stellt sonst hinter die größte", () => {
    expect(naechsteSortierung([])).toBe(1);
    expect(naechsteSortierung([0, 0])).toBe(1);
    expect(naechsteSortierung([3, 7, 2])).toBe(8);
  });
});

describe("verschiebe", () => {
  it("tauscht mit dem Nachbarn und lässt den Rand stehen", () => {
    expect(verschiebe(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(verschiebe(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(verschiebe(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(verschiebe(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});
