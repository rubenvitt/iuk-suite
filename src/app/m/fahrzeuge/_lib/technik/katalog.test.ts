import { describe, expect, it } from "vitest";
import { BESONDERHEITEN, type Motorart } from "../akte/typen";
import { KATALOG, punkteFuer, punktTitel, type AkteFuerKatalog } from "./katalog";

const akte = (art: "fahrzeug" | "anhaenger", motorArt: Motorart | null, besonderheiten: string[] = []): AkteFuerKatalog =>
  ({ fahrzeug: { art }, technik: { motorArt, besonderheiten } });

const schluessel = (a: AkteFuerKatalog) => punkteFuer(a).flatMap((k) => k.punkte.map((p) => `${k.schluessel}.${p.schluessel}`));

describe("Prüfpunkte", () => {
  it("hält die Schlüssel fest — sie stehen in Produktionsdaten und sind nicht umbenennbar", () => {
    expect(KATALOG.map((k) => `${k.schluessel}: ${k.punkte.map((p) => p.schluessel).join(" ")}`)).toEqual([
      "energie: tank ladezustand adblue",
      "karosserie: rundgang scheiben kennzeichen",
      "tueren: tueren trittstufen aufbau",
      "reifen: reifen reifendruck raeder",
      "betrieb: motoroel kuehlmittel waschwasser dichtheit",
      "licht: fahrlicht bremslicht blinker rueckfahrlicht kennzeichenlicht ruecklicht stecker umfeldlicht",
      "signal: optisch akustisch bedienteil",
      "sicht: wischer waschanlage spiegel kamera freiesicht",
      "fahrerplatz: start warnanzeigen geraeusche hupe gurte sitze",
      "bremsen: betriebsbremse feststellbremse lenkung kupplung",
      "sonder: ladebordwand rampe etrittstufe ahk landstrom",
    ]);
  });

  it("jede Besonderheit, die einen Punkt einblendet, steht in den Vorschlägen der Akte", () => {
    const noetig = KATALOG.flatMap((k) => [k.besonderheit, ...k.punkte.map((p) => p.besonderheit)]).filter((b): b is string => !!b);
    for (const b of noetig) expect(BESONDERHEITEN as readonly string[]).toContain(b);
  });

  it("ein Diesel ohne Besonderheiten: Tank und Motoröl, kein Ladezustand, keine Sonderausstattung, kein Anhängerpunkt", () => {
    const s = schluessel(akte("fahrzeug", "diesel"));
    expect(s).toContain("energie.tank");
    expect(s).toContain("betrieb.motoroel");
    expect(s).not.toContain("energie.ladezustand");
    expect(s).not.toContain("energie.adblue");
    expect(s).not.toContain("licht.ruecklicht");
    expect(s).not.toContain("bremsen.kupplung");
    expect(punkteFuer(akte("fahrzeug", "diesel")).map((k) => k.schluessel)).not.toContain("signal");
    expect(punkteFuer(akte("fahrzeug", "diesel")).map((k) => k.schluessel)).not.toContain("sonder");
    expect(punkteFuer(akte("fahrzeug", "diesel")).find((k) => k.schluessel === "energie")?.punkte).toEqual([{ schluessel: "tank", titel: "Tankfüllstand", stufe: true }]);
  });

  it("Elektro: Ladezustand statt Tank, kein Motoröl; Hybrid: beides", () => {
    const e = schluessel(akte("fahrzeug", "elektro"));
    expect(e).toContain("energie.ladezustand");
    expect(e).not.toContain("energie.tank");
    expect(e).not.toContain("betrieb.motoroel");
    const h = schluessel(akte("fahrzeug", "diesel-hybrid"));
    expect(h).toEqual(expect.arrayContaining(["energie.tank", "energie.ladezustand", "betrieb.motoroel"]));
  });

  it("Antrieb nicht erfasst zählt nicht als Elektro", () => {
    const s = schluessel(akte("fahrzeug", null));
    expect(s).toContain("energie.tank");
    expect(s).not.toContain("energie.ladezustand");
  });

  it("ein Anhänger: Rücklicht, Stecker, Zugöse; kein Fahrerplatz, keine Energie ohne AdBlue", () => {
    const k = punkteFuer(akte("anhaenger", null));
    expect(k.map((x) => x.schluessel)).toEqual(["karosserie", "tueren", "reifen", "betrieb", "licht", "bremsen"]);
    expect(k.find((x) => x.schluessel === "licht")?.punkte.map((p) => p.schluessel)).toEqual(["bremslicht", "blinker", "kennzeichenlicht", "ruecklicht", "stecker"]);
    expect(k.find((x) => x.schluessel === "bremsen")?.punkte.map((p) => p.schluessel)).toEqual(["feststellbremse", "kupplung"]);
    expect(k.find((x) => x.schluessel === "betrieb")?.punkte.map((p) => p.schluessel)).toEqual(["dichtheit"]);
  });

  it("Besonderheiten blenden Kategorien und Punkte ein, ohne Rücksicht auf Groß und Klein", () => {
    const s = schluessel(akte("fahrzeug", "diesel", ["Sondersignal", "adblue", "Rückfahrkamera", "Rampe", "Elektrische Trittstufe", "Ladebordwand", "Anhängerkupplung", "Landstrom"]));
    expect(s).toEqual(expect.arrayContaining([
      "energie.adblue", "signal.optisch", "signal.akustisch", "signal.bedienteil", "sicht.kamera",
      "sonder.ladebordwand", "sonder.rampe", "sonder.etrittstufe", "sonder.ahk", "sonder.landstrom",
    ]));
    expect(schluessel(akte("anhaenger", null, ["AdBlue"]))).toContain("energie.adblue");
  });

  it("Titel aus dem Katalog nach Kategorie und Punkt", () => {
    expect(punktTitel("licht", "bremslicht")).toBe("Bremslicht");
    expect(punktTitel("sicht", "bremslicht")).toBeNull();
    expect(punktTitel(null, null)).toBeNull();
  });
});
