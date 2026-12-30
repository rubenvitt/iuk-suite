import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { freieAdresse, kurzAus, KURZ_ADRESSE_MAX, KURZ_BELEGT, KURZ_MUSTER } from "./kurz";

describe("Kurzadresse (IDA-520)", () => {
  it("entsteht aus dem Namen", () => {
    expect(kurzAus("AP 01")).toBe("ap01");
    expect(kurzAus("I&K-Kiste 1 – Kabel")).toMatch(KURZ_MUSTER);
    expect(kurzAus("Zelt-Heizlüfter größer")).toMatch(KURZ_MUSTER);
    expect(kurzAus("Ein sehr langer Gerätename, der nicht passt").length).toBeLessThanOrEqual(KURZ_ADRESSE_MAX);
  });

  it("weicht aus, wenn sie vergeben ist oder eine Seite der App so heißt", () => {
    const da = new Set(["ap01"]);
    const zweite = freieAdresse("AP 01", (k) => da.has(k));
    expect(zweite).toMatch(KURZ_MUSTER);
    expect(zweite).not.toBe("ap01");
    // Auch mit Zählung bleibt sie so kurz, dass das Formular sie annimmt.
    const lang = "x".repeat(40);
    expect(freieAdresse(lang, (k) => k === kurzAus(lang))!.length).toBeLessThanOrEqual(KURZ_ADRESSE_MAX);
    expect(freieAdresse("Geräte", () => false)).not.toBe("geraete");
  });

  it("jeder feste Pfad des Moduls ist gesperrt", () => {
    const wurzel = "src/app/m/wartung";
    const segmente = (ordner: string): string[] => readdirSync(ordner, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => {
      if (e.name.startsWith("(")) return segmente(`${ordner}/${e.name}`);
      return e.name.startsWith("_") || e.name.startsWith("[") ? [] : [e.name];
    });
    expect(existsSync(wurzel)).toBe(true);
    expect(segmente(wurzel).filter((s) => !KURZ_BELEGT.has(s))).toEqual([]);
  });
});
