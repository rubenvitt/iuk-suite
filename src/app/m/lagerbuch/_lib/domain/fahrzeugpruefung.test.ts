import { describe, expect, it } from "vitest";
import {
  fahrzeugEingabeFehler, fahrzeugNutzlast, fahrzeugOffen, istErsteHilfeKasten, kmAkteText, kmFragtNach, kmText,
  nachgefuelltText, punktErgebnisText, punkteFuer, punktInfo, punktTitel, wirksameAntwort, type FahrzeugStand,
} from "./fahrzeugpruefung";

/** IDA-449 — die feste Liste und ihre Regeln, die Insel und Abschluss teilen. */
describe("Schritt „Fahrzeug“ — Liste und Regeln", () => {
  it("Fahrzeug: WOLKE plus Reifen; Anhänger: Licht, Kupplung, Reifen", () => {
    expect(punkteFuer("fahrzeug")).toEqual(["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen"]);
    expect(punkteFuer("anhaenger")).toEqual(["licht", "kupplung", "reifen"]);
    expect(punktInfo("licht", "anhaenger").was).toContain("Stecker");
    expect(punktInfo("licht", "fahrzeug").was).toContain("Blaulicht");
  });

  it("nachgefüllt nur, wo es das gibt", () => {
    expect(punkteFuer("fahrzeug").filter((p) => punktInfo(p, "fahrzeug").nachgefuellt))
      .toEqual(["wasser", "oel", "erstehilfe", "reifen"]);
  });

  it("der Tank: ¼ oder weniger ist ein Mangel, getankt nachgefüllt", () => {
    expect(wirksameAntwort("kraftstoff", { stufe: "viertel" })).toBe("mangel");
    expect(wirksameAntwort("kraftstoff", { stufe: "getankt" })).toBe("nachgefuellt");
    expect(wirksameAntwort("kraftstoff", { stufe: "halb" })).toBe("ok");
    expect(wirksameAntwort("kraftstoff", { antwort: "ok" })).toBeUndefined();
  });

  it("erkennt den Erste-Hilfe-Kasten am Namen", () => {
    for (const n of ["Erste-Hilfe-Kasten", "KFZ-Verbandkasten", "Verbandskasten DIN 13164", "erste hilfe Tasche"]) {
      expect(istErsteHilfeKasten(n)).toBe(true);
    }
    for (const n of ["AED", "Verbandmaterial", "Absaugpumpe"]) expect(istErsteHilfeKasten(n)).toBe(false);
  });

  it("offen: jeder Punkt, der Kilometerstand und eine unbestätigte kleinere Zahl", () => {
    const leer: FahrzeugStand = { punkte: {} };
    expect(fahrzeugOffen("fahrzeug", leer, null)).toBe(8);
    expect(fahrzeugOffen("anhaenger", leer, null)).toBe(3);
    const fertig: FahrzeugStand = {
      punkte: Object.fromEntries(punkteFuer("fahrzeug").map((p) => [p, p === "kraftstoff" ? { stufe: "voll" } : { antwort: "ok" }])),
      km: 100,
    };
    expect(fahrzeugOffen("fahrzeug", fertig, 90)).toBe(0);
    expect(kmFragtNach(fertig, 200)).toBe(true);
    expect(fahrzeugOffen("fahrzeug", fertig, 200)).toBe(1);
    expect(fahrzeugOffen("fahrzeug", { ...fertig, kmBestaetigt: 100 }, 200)).toBe(0);
    // Eine andere Zahl fragt neu.
    expect(kmFragtNach({ ...fertig, km: 99, kmBestaetigt: 100 }, 200)).toBe(true);
  });

  it("die Nutzlast sendet die Bemerkung nur beim Mangel, die Stufe nur beim Tank", () => {
    const stand: FahrzeugStand = {
      punkte: {
        wasser: { antwort: "ok", bemerkung: "egal" }, oel: { antwort: "mangel", bemerkung: " tropft " },
        kraftstoff: { stufe: "halb", antwort: "ok" },
      },
      km: 7,
    };
    expect(fahrzeugNutzlast("fahrzeug", stand)).toEqual({
      punkte: [
        { punkt: "wasser", antwort: "ok" }, { punkt: "oel", antwort: "mangel", bemerkung: "tropft" },
        { punkt: "kraftstoff", stufe: "halb" },
      ],
      km: 7,
    });
    expect(fahrzeugNutzlast("anhaenger", stand).km).toBeNull();
  });

  it("die Prüfung des Abschlusses", () => {
    const voll = fahrzeugNutzlast("fahrzeug", {
      punkte: Object.fromEntries(punkteFuer("fahrzeug").map((p) => [p, p === "kraftstoff" ? { stufe: "voll" } : { antwort: "ok" }])),
      km: 1,
    });
    expect(fahrzeugEingabeFehler("fahrzeug", voll)).toBeNull();
    expect(fahrzeugEingabeFehler("fahrzeug", { ...voll, km: null })).toBe("Der Kilometerstand fehlt");
    expect(fahrzeugEingabeFehler("fahrzeug", { ...voll, punkte: voll.punkte.slice(1) })).toBe("Ein Prüfpunkt ist nicht beantwortet");
    expect(fahrzeugEingabeFehler("fahrzeug", { ...voll, punkte: [...voll.punkte, voll.punkte[0]] })).toBe("Prüfpunkt wurde doppelt beantwortet");
    expect(fahrzeugEingabeFehler("anhaenger", voll)).toBe("Prüfpunkt gehört nicht zu diesem Fahrzeug");
  });

  it("Texte", () => {
    expect(kmText(84210)).toBe("84.210 km");
    expect(punktTitel("adblue")).toBe("adblue");
    expect(nachgefuelltText({ punkt: "reifen", antwort: "nachgefuellt" })).toBe("Reifen Luft aufgefüllt");
    expect(nachgefuelltText({ punkt: "kraftstoff", antwort: "nachgefuellt", stufe: "getankt" })).toBe("getankt");
  });
});

describe("Anzeige auf der Check-Detailseite (IDA-449)", () => {
  it("nennt je Punkt, was war", () => {
    expect(punktErgebnisText({ punkt: "oel", antwort: "ok" })).toBe("in Ordnung");
    expect(punktErgebnisText({ punkt: "reifen", antwort: "nachgefuellt" })).toBe("Luft aufgefüllt");
    expect(punktErgebnisText({ punkt: "licht", antwort: "mangel", bemerkung: "Blinker hinten links" }))
      .toBe("Mangel: Blinker hinten links");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "ok", stufe: "halb" })).toBe("Tank ½");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "mangel", stufe: "viertel" })).toBe("Tank ¼ oder weniger (Mangel)");
    expect(punktErgebnisText({ punkt: "kraftstoff", antwort: "nachgefuellt", stufe: "getankt" })).toBe("getankt");
  });

  it("sagt, wohin der Kilometerstand ging", () => {
    expect(kmAkteText(undefined, undefined)).toBeNull();
    expect(kmAkteText(84_210, "uebernommen")).toBe("84.210 km, in die Fahrzeugakte übernommen");
    expect(kmAkteText(8_421, "niedriger")).toBe("8.421 km, niedriger als in der Fahrzeugakte, dort nicht übernommen");
  });
});
