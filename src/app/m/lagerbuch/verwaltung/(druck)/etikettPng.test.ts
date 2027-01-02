import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { dateiname, einpassen, mit300dpi, umbrechen } from "./etikettPng";

/** Jedes Zeichen ist halb so breit wie hoch. Wie es mit der echten Schrift aussieht, prüft der Browser-Test. */
const messenIn = (px: number) => (t: string) => t.length * px * 0.5;
const feld = { breite: 200, hoehe: 90, max: 40, min: 10 };

describe("etikettPng", () => {
  it("bricht an Leerzeichen und nur im Notfall im Wort", () => {
    expect(umbrechen("aa bb cc", 5, (t) => t.length)).toEqual({ zeilen: ["aa bb", "cc"], gebrochen: false });
    expect(umbrechen("a bcdefgh", 5, (t) => t.length)).toEqual({ zeilen: ["a", "bcdef", "gh"], gebrochen: true });
  });

  it("nimmt die größte Schrift, in der kein Wort bricht", () => {
    expect(einpassen("Fach 1", feld, messenIn)).toEqual({ px: 40, zeilen: ["Fach 1"] });
    expect(einpassen("Sauerstofftasche", feld, messenIn)).toEqual({ px: 24, zeilen: ["Sauerstofftasche"] });
  });

  it("bricht nicht an einem geschützten Leerzeichen", () => {
    expect(umbrechen("aa\u00a0– bb", 5, (t) => t.length).zeilen).toEqual(["aa\u00a0–", "bb"]);
  });

  it("lässt kein einzelnes Zeichen in der letzten Zeile stehen", () => {
    expect(einpassen("Schrank links A", feld, messenIn).zeilen).toEqual(["Schrank", "links A"]);
  });

  it("kürzt einen zu langen Namen sichtbar", () => {
    const { px, zeilen } = einpassen("Wort ".repeat(200), feld, messenIn);
    expect(px).toBe(10);
    expect(zeilen).toHaveLength(8);
    expect(zeilen.at(-1)).toMatch(/…$/);
  });

  it("trägt 300 dpi ein, und die Datei bleibt ein gültiges PNG", async () => {
    const roh = await sharp({ create: { width: 3, height: 2, channels: 3, background: "#fff" } }).png().toBuffer();
    const fertig = Buffer.from(await mit300dpi(new Uint8Array(roh)).arrayBuffer());
    expect(await sharp(fertig).metadata()).toMatchObject({ width: 3, height: 2, density: 300 });
    await expect(sharp(fertig).raw().toBuffer()).resolves.toHaveLength(18);
  });

  it("baut einen Dateinamen ohne verbotene Zeichen", () => {
    expect(dateiname({ art: "fach", name: "Links/Rechts: oben" })).toBe("Fach Links-Rechts- oben.png");
  });
});
