import { afterEach, describe, expect, it } from "vitest";
import { ausWanduhr, setzeAktiveZeitzone, STANDARD_ZEITZONE, wanduhr, zeitspanne } from "./index";

/** Herkunft: Schichtplanung (`schichtplan/_lib/zeit.test.ts`), mit IDA-418 nach `core` gezogen. */
afterEach(() => setzeAktiveZeitzone(STANDARD_ZEITZONE));

describe("Wanduhr in der Suite-Zone", () => {
  it("Wanduhr und zurück, unabhängig von der Zone des Prozesses", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    const ms = ausWanduhr({ jahr: 2026, monat: 11, tag: 14, stunde: 8, minute: 0 });
    expect(new Date(ms).toISOString()).toBe("2026-11-14T07:00:00.000Z");
    expect(wanduhr(ms)).toEqual({ jahr: 2026, monat: 11, tag: 14, stunde: 8, minute: 0 });
  });

  it("an Zeitumstellungstagen bleibt die Wanduhr die eingegebene", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    const iso = (stunde: number, minute: number, tag: number, monat: number) => new Date(ausWanduhr({ jahr: 2026, monat, tag, stunde, minute })).toISOString();
    expect(iso(8, 0, 29, 3)).toBe("2026-03-29T06:00:00.000Z");
    expect(iso(1, 30, 29, 3)).toBe("2026-03-29T00:30:00.000Z");
    expect(iso(2, 30, 29, 3)).toBe("2026-03-29T01:30:00.000Z"); // gibt es nicht: wird 03:30 Sommerzeit
    expect(iso(8, 0, 25, 10)).toBe("2026-10-25T07:00:00.000Z");
    expect(iso(2, 30, 25, 10)).toBe("2026-10-25T00:30:00.000Z"); // doppelt: das erste Vorkommen
    expect(iso(0, 0, 25, 10)).toBe("2026-10-24T22:00:00.000Z");
  });

  it("eine andere Suite-Zone verschiebt die Wanduhr", () => {
    setzeAktiveZeitzone("UTC");
    expect(new Date(ausWanduhr({ jahr: 2026, monat: 11, tag: 14, stunde: 8, minute: 0 })).toISOString()).toBe("2026-11-14T08:00:00.000Z");
  });

  it("Mitternacht ist Stunde 0, nicht 24", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    expect(wanduhr(Date.UTC(2026, 10, 14, 23))).toEqual({ jahr: 2026, monat: 11, tag: 15, stunde: 0, minute: 0 });
  });
});

describe("zeitspanne", () => {
  it("mit 24:00 am Tagesende und über Mitternacht", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    const sechzehn = ausWanduhr({ jahr: 2026, monat: 11, tag: 14, stunde: 16, minute: 0 });
    const mitternacht = ausWanduhr({ jahr: 2026, monat: 11, tag: 15, stunde: 0, minute: 0 });
    expect(zeitspanne(sechzehn, mitternacht)).toBe("16:00–24:00");
    expect(zeitspanne(sechzehn, mitternacht + 6 * 3_600_000)).toBe("Sa., 14.11. 16:00 – So., 15.11. 06:00");
  });

  it("mit Tag, wenn gewünscht", () => {
    setzeAktiveZeitzone("Europe/Berlin");
    const acht = ausWanduhr({ jahr: 2026, monat: 11, tag: 14, stunde: 8, minute: 0 });
    expect(zeitspanne(acht, acht + 8 * 3_600_000, true)).toBe("Sa., 14.11., 08:00–16:00");
  });
});
