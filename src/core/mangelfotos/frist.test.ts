import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fristMonate, loeschGrenze, mangelfotoLauf, starteMangelfotoTakt } from "./frist";

beforeEach(() => vi.stubEnv("MANGELFOTOS_LOESCHEN_NACH_MONATEN", ""));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Löschfrist für Mängelfotos", () => {
  it("löscht ohne Frist oder mit unlesbarer Frist nichts", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loesche = vi.fn(() => 1);
    for (const wert of ["", "  ", "0", "-3", "12 Monate", "1.5", "0x10"]) {
      vi.stubEnv("MANGELFOTOS_LOESCHEN_NACH_MONATEN", wert);
      expect(fristMonate(), wert).toBeNull();
      expect(mangelfotoLauf("test", loesche)).toBe(0);
    }
    expect(loesche).not.toHaveBeenCalled();
  });

  it("rechnet die Grenze in Kalendermonaten und in der Suite-Zone", () => {
    expect(loeschGrenze(new Date("2027-12-30T10:00:00Z"), 12)).toBe("2026-12-30");
    expect(loeschGrenze(new Date("2028-02-29T10:00:00Z"), 12)).toBe("2027-02-28");
    expect(loeschGrenze(new Date("2027-03-31T10:00:00Z"), 1)).toBe("2027-02-28");
    expect(loeschGrenze(new Date("2027-01-15T10:00:00Z"), 1)).toBe("2026-12-15");
    // 23:30 UTC ist in Berlin schon der nächste Tag.
    expect(loeschGrenze(new Date("2027-12-30T23:30:00Z"), 12)).toBe("2026-12-31");
  });

  it("wirft nie", () => {
    vi.stubEnv("MANGELFOTOS_LOESCHEN_NACH_MONATEN", "12");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(mangelfotoLauf("test", () => { throw new Error("kaputt"); })).toBe(0);
  });

  it("läuft nicht beim Start, sondern nach zehn Minuten und dann alle sechs Stunden, je Modul einmal", () => {
    vi.useFakeTimers();
    vi.stubEnv("MANGELFOTOS_LOESCHEN_NACH_MONATEN", "12");
    const loesche = vi.fn(() => 0);
    starteMangelfotoTakt("takt", loesche);
    starteMangelfotoTakt("takt", loesche);
    expect(loesche).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10 * 60_000);
    expect(loesche).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6 * 60 * 60_000);
    expect(loesche).toHaveBeenCalledTimes(2);
  });
});
