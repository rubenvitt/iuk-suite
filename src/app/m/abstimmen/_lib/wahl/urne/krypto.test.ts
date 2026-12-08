import { describe, expect, it } from "vitest";
import type { Stimmzettel } from "../stimmzettel";
import {
  erzeugeAuszaehlschluessel,
  istUrnenChiffre,
  oeffneMitZettelSchluessel,
  passtSchluessel,
  verschluesseleStimmzettel,
  zettelSchluessel,
} from "./krypto";

const zettel: Stimmzettel = { art: "auswahl", gewaehlt: ["k1", "k2"] };

describe("Urnen-Krypto", () => {
  it("Schlüsselformat: öffentlich raw base64url, privat mit Präfix ABST1.", async () => {
    const s = await erzeugeAuszaehlschluessel();
    expect(s.oeffentlich).toMatch(/^[A-Za-z0-9_-]{87}$/); // 65 Byte
    expect(s.privat.startsWith("ABST1.")).toBe(true);
  });

  it("Rundlauf: verschlüsseln → Zettelschlüssel → öffnen", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    expect(chiffre.split(".")).toHaveLength(4);
    expect(chiffre.startsWith("v1.")).toBe(true);
    expect(istUrnenChiffre(chiffre)).toBe(true);
    expect(istUrnenChiffre(chiffre.slice(0, -1))).toBe(false);
    const k = await zettelSchluessel(chiffre, s.privat, "wahl-1");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toEqual(zettel);
  });

  it("alle Chiffren gleich lang, egal wie viele Namen", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const zettelListe: Stimmzettel[] = [
      { art: "auswahl", enthaltung: true },
      { art: "auswahl", gewaehlt: ["a"] },
      { art: "auswahl", gewaehlt: Array.from({ length: 12 }, (_, i) => `kandidat-mit-langer-id-${i}`) },
      { art: "einzeln", je: { a: "ja", b: "enthaltung", c: "nein" } },
    ];
    const laengen = new Set(await Promise.all(zettelListe.map(async (z) => (await verschluesseleStimmzettel(z, s.oeffentlich, "w")).length)));
    expect(laengen.size).toBe(1);
  });

  it("zu großer Zettel → wirft statt die Länge zu verraten", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const riesig: Stimmzettel = { art: "auswahl", gewaehlt: Array.from({ length: 100 }, (_, i) => `id-${i}-xxxxxxxxxxxx`) };
    await expect(verschluesseleStimmzettel(riesig, s.oeffentlich, "w")).rejects.toThrow();
  });

  it("anderer privater Schlüssel → null", async () => {
    const [s, fremd] = await Promise.all([erzeugeAuszaehlschluessel(), erzeugeAuszaehlschluessel()]);
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluessel(chiffre, fremd.privat, "wahl-1");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toBeNull();
  });

  it("andere wahlId → null", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluessel(chiffre, s.privat, "wahl-2");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toBeNull();
  });

  it("manipulierte oder kaputte Eingaben → null, wirft nie", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluessel(chiffre, s.privat, "wahl-1");
    const teile = chiffre.split(".");
    const ct = teile[3];
    const gekippt = [...teile.slice(0, 3), (ct[0] === "A" ? "B" : "A") + ct.slice(1)].join(".");
    for (const [c, sch] of [
      [gekippt, k],
      ["", k],
      ["v2." + teile.slice(1).join("."), k],
      [chiffre + ".x", k],
      [chiffre, ""],
      [chiffre, "kurz"],
      [chiffre, "!!!!"],
      ["v1.a.b.c", k],
    ] as const) {
      expect(await oeffneMitZettelSchluessel(c, sch)).toBeNull();
    }
  });

  it("passtSchluessel", async () => {
    const [s, fremd] = await Promise.all([erzeugeAuszaehlschluessel(), erzeugeAuszaehlschluessel()]);
    expect(await passtSchluessel(s.privat, s.oeffentlich)).toBe(true);
    expect(await passtSchluessel(fremd.privat, s.oeffentlich)).toBe(false);
    expect(await passtSchluessel("ABST1.kaputt", s.oeffentlich)).toBe(false);
    expect(await passtSchluessel(s.privat.slice(6), s.oeffentlich)).toBe(false);
    expect(await passtSchluessel(s.privat, "kaputt")).toBe(false);
  });
});
