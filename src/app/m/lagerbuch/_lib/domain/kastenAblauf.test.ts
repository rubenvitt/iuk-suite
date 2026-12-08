import { describe, it, expect } from "vitest";
import { ablaufNachEingabe, kastenAblauf, monatsEnde, monatText, monatVon } from "./kastenAblauf";

/** IDA-461 — der Monat auf dem Erste-Hilfe-Kasten wird der letzte Tag dieses Monats. */
describe("monatsEnde", () => {
  it("nimmt den letzten Tag, auch im Februar und im Schaltjahr", () => {
    expect(monatsEnde("2027-01")).toBe("2027-01-31");
    expect(monatsEnde("2027-02")).toBe("2027-02-28");
    expect(monatsEnde("2028-02")).toBe("2028-02-29");
    expect(monatsEnde("2027-04")).toBe("2027-04-30");
    expect(monatsEnde("2027-12")).toBe("2027-12-31");
  });
});

describe("monatVon / monatText", () => {
  it("liest den Monat aus dem Tag; ohne Datum leer", () => {
    expect(monatVon("2028-02-29")).toBe("2028-02");
    expect(monatVon(null)).toBe("");
    expect(monatVon(undefined)).toBe("");
  });

  it("schreibt den Monat, wie er auf dem Kasten steht", () => {
    expect(monatText("2028-02")).toBe("02/2028");
  });
});

describe("ablaufNachEingabe", () => {
  it("ein anderer Monat ersetzt das Datum durch dessen letzten Tag", () => {
    expect(ablaufNachEingabe(null, "2031-05")).toBe("2031-05-31");
    expect(ablaufNachEingabe("2026-10-31", "2031-05")).toBe("2031-05-31");
  });

  it("derselbe Monat laesst den tagesgenau gepflegten Tag stehen", () => {
    expect(ablaufNachEingabe("2028-02-10", "2028-02")).toBe("2028-02-10");
  });

  it("keine, eine leere oder eine halbe Eingabe loescht nichts", () => {
    expect(ablaufNachEingabe("2028-02-10", undefined)).toBe("2028-02-10");
    expect(ablaufNachEingabe("2028-02-10", "")).toBe("2028-02-10");
    expect(ablaufNachEingabe("2028-02-10", "2031-13")).toBe("2028-02-10");
    expect(ablaufNachEingabe(null, "")).toBeNull();
  });
});

describe("kastenAblauf", () => {
  const JETZT = new Date("2026-12-08T10:00:00Z");

  it("ohne Datum: nichts erfasst, nichts abgelaufen", () => {
    const k = kastenAblauf(null, undefined, JETZT);
    expect(k).toMatchObject({ tag: null, monat: "" });
    expect(k.stand).toMatchObject({ keinDatum: true, ueberfaellig: false });
  });

  it("der laufende Monat gilt noch und warnt; der Vormonat ist abgelaufen", () => {
    expect(kastenAblauf(null, "2026-12", JETZT).stand).toMatchObject({ ueberfaellig: false, ampel: "gelb" });
    expect(kastenAblauf(null, "2026-11", JETZT).stand).toMatchObject({ ueberfaellig: true, ampel: "rot" });
  });

  it("die Eingabe schlaegt das Gespeicherte — ein neuer Kasten ist nicht mehr abgelaufen", () => {
    const k = kastenAblauf("2026-10-31", "2031-05", JETZT);
    expect(k).toMatchObject({ tag: "2031-05-31", monat: "2031-05" });
    expect(k.stand).toMatchObject({ ueberfaellig: false, ampel: "gruen" });
  });
});
