import { afterEach, describe, expect, it } from "vitest";
import { setzeAktiveZeitzone, STANDARD_ZEITZONE } from "@/core/zeit";
import { isoMitVersatz, rasten, stunden } from "./zeit";

afterEach(() => setzeAktiveZeitzone(STANDARD_ZEITZONE));

/** Wanduhr und `zeitspanne` prüft seit IDA-418 `core/zeit/wanduhr.test.ts`. */
describe("Zeiten in der Suite-Zone", () => {
  it("ISO mit Versatz der Suite-Zone, auch in der doppelten Herbststunde", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    expect(isoMitVersatz(Date.UTC(2027, 5, 26, 12))).toBe("2027-06-26T14:00+02:00");
    expect(isoMitVersatz(Date.UTC(2026, 10, 14, 7, 5, 30))).toBe("2026-11-14T08:05+01:00");
    expect(isoMitVersatz(Date.UTC(2026, 9, 25, 0, 30))).toBe("2026-10-25T02:30+02:00");
    expect(isoMitVersatz(Date.UTC(2026, 9, 25, 1, 30))).toBe("2026-10-25T02:30+01:00");
    setzeAktiveZeitzone("America/St_Johns");
    expect(isoMitVersatz(Date.UTC(2026, 10, 14, 12))).toBe("2026-11-14T08:30-03:30");
    setzeAktiveZeitzone("UTC");
    expect(isoMitVersatz(Date.UTC(2026, 10, 14, 12))).toBe("2026-11-14T12:00+00:00");
  });

  it("rastet auf 5 Minuten und schreibt Dauern, wie man sie sagt", () => {
    expect(rasten(2 * 60_000)).toBe(0);
    expect(rasten(7 * 60_000)).toBe(5 * 60_000);
    expect(rasten(8 * 60_000)).toBe(10 * 60_000);
    expect(stunden(9_000_000)).toBe("2 h 30 min");
    expect(stunden(13.75 * 3_600_000)).toBe("13 h 45 min");
    expect(stunden(15 * 60_000)).toBe("15 min");
    expect(stunden(10 * 60_000)).toBe("10 min");
    expect(stunden(8 * 3_600_000)).toBe("8 h");
  });
});
