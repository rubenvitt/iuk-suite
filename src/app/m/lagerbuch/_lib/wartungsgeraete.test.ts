import { describe, expect, it } from "vitest";
import { nachFach } from "./wartungsgeraete";

describe("nachFach", () => {
  it("gruppiert nach Fach und stellt Geräte ohne Fach ans Ende", () => {
    expect(nachFach([
      { name: "Kochplatte", fach: "" },
      { name: "Stromerzeuger", fach: "G3" },
      { name: "Kabeltrommel", fach: "G3 " },
      { name: "Lampe", fach: "G1" },
    ])).toEqual([
      { fach: "G3", namen: ["Stromerzeuger", "Kabeltrommel"] },
      { fach: "G1", namen: ["Lampe"] },
      { fach: "", namen: ["Kochplatte"] },
    ]);
  });
  it("ist ohne Geräte leer", () => expect(nachFach([])).toEqual([]));
});
