import { describe, expect, it } from "vitest";
import { wahlArt } from "./art";

describe("wahlArt", () => {
  it("so viele oder weniger Kandidierende als Plätze → einzeln", () => {
    expect(wahlArt(1, 1)).toBe("einzeln");
    expect(wahlArt(2, 2)).toBe("einzeln");
    expect(wahlArt(1, 3)).toBe("einzeln");
  });
  it("mehr Kandidierende als Plätze → auswahl", () => {
    expect(wahlArt(3, 2)).toBe("auswahl");
  });
});
