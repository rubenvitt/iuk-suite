import { describe, expect, it } from "vitest";
import { auffaelligHoch, obergrenze, sollMaxNorm, sollText, ueberschuss } from "./sollBereich";

describe("Soll mit „OK bis“ (IDA-247)", () => {
  it("ohne Bereich ist das Soll die Obergrenze", () => {
    expect(obergrenze(2, null)).toBe(2);
    expect(ueberschuss(8, 2, null)).toBe(6);
    expect(ueberschuss(2, 2, undefined)).toBe(0);
  });

  it("mit Bereich zählt erst, was über „OK bis“ liegt", () => {
    expect(obergrenze(2, 4)).toBe(4);
    expect(ueberschuss(4, 2, 4)).toBe(0);
    expect(ueberschuss(7, 2, 4)).toBe(3);
  });

  it("eine Lücke ist nie Überschuss", () => {
    expect(ueberschuss(0, 2, 4)).toBe(0);
  });

  it("„OK bis“ gleich oder unter dem Soll ist kein Bereich", () => {
    expect(sollMaxNorm(4, 4)).toBeNull();
    expect(sollMaxNorm(5, 4)).toBeNull();
    expect(sollMaxNorm(2, 4)).toBe(4);
    expect(obergrenze(5, 4)).toBe(5);
  });

  it("schreibt den Bereich mit Halbgeviertstrich", () => {
    expect(sollText(2, null)).toBe("2");
    expect(sollText(2, 4)).toBe("2–4");
    expect(sollText(4, 4)).toBe("4");
  });
});

describe("Rückfrage bei auffällig hoher Zählung (IDA-443)", () => {
  it("fragt erst über dem Doppelten der Obergrenze nach", () => {
    expect(auffaelligHoch(10, 5, null)).toBe(false);
    expect(auffaelligHoch(11, 5, null)).toBe(true);
    expect(auffaelligHoch(50, 2, null)).toBe(true);
  });

  it("verlangt mindestens 3 über der Obergrenze", () => {
    // Soll 1: 3 ist mehr als doppelt so viel, aber nur 2 drüber
    expect(auffaelligHoch(3, 1, null)).toBe(false);
    expect(auffaelligHoch(4, 1, null)).toBe(true);
    // Soll 0: jedes Stück ist „mehr als doppelt", gefragt wird ab 3
    expect(auffaelligHoch(2, 0, null)).toBe(false);
    expect(auffaelligHoch(3, 0, null)).toBe(true);
  });

  it("misst an „OK bis“, nicht am Soll", () => {
    expect(auffaelligHoch(8, 2, 4)).toBe(false);
    expect(auffaelligHoch(9, 2, 4)).toBe(true);
  });

  it("eine Lücke ist nie auffällig hoch", () => {
    expect(auffaelligHoch(0, 2, null)).toBe(false);
  });
});
