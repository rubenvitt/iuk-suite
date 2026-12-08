import { describe, expect, it } from "vitest";
import { effektiverStatus } from "./zustand";

describe("effektiverStatus", () => {
  it("offen mit abgelaufener Frist gilt als geschlossen", () => {
    expect(effektiverStatus({ status: "offen", frist: 1000 }, 1000)).toBe("geschlossen");
    expect(effektiverStatus({ status: "offen", frist: 1000 }, 999)).toBe("offen");
  });
  it("ohne Frist und in anderen Zuständen bleibt der gespeicherte Zustand", () => {
    expect(effektiverStatus({ status: "offen", frist: null }, 5)).toBe("offen");
    expect(effektiverStatus({ status: "entwurf", frist: 1 }, 5)).toBe("entwurf");
    expect(effektiverStatus({ status: "ausgezaehlt", frist: 1 }, 5)).toBe("ausgezaehlt");
  });
});
