import { describe, expect, it } from "vitest";
import { platzhalterId, setzeDateien } from "./neueDateien";
import { ADMIN, GRUPPE, IUK, NUTZER } from "./testAkteure";
import { testDb } from "./testDb";
import { linkInFreigabe, verweisAufloeser, verweisSchnipsel, type Verweisziel } from "./verweise";
import { bereichAendern, bereichAnlegen, freigabeEinschalten, freigabeOeffnen, seiteAendern, seiteAnlegen, seiteLoeschen, verweisLink, verweisziele } from "./vorgaenge";

const ziel = (titel: string, slug: string, hier = true, bereich = "funk"): Verweisziel => ({ titel, slug, hier, bereich, pfad: `/b/${bereich}/${slug}` });
const UUID = "0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4";

describe("[[Titel]] auflösen", () => {
  it("eigener Bereich vor anderen, Titel vor Slug, ohne Groß-/Kleinschreibung", () => {
    const loese = verweisAufloeser([ziel("Akkus", "akkus", false, "technik"), ziel("Akkus", "akkus-2"), ziel("Funkkanäle", "kanaele"), ziel("Nur dort", "nur-dort", false, "technik")]);
    expect(loese("akkus")).toBe("/b/funk/akkus-2");
    expect(loese(" funkKANÄLE ")).toBe("/b/funk/kanaele");
    expect(loese("Kanäle")).toBe("/b/funk/kanaele"); // früherer Titel, der Slug blieb
    expect(loese("Nur dort")).toBe("/b/technik/nur-dort");
    expect(loese("Gibt es nicht")).toBeNull();
    expect(loese("???")).toBeNull();
  });

  it("der Schnipsel kommt immer auf der gewählten Seite an", () => {
    const ziele = [ziel("Akkus", "akkus"), ziel("Akkus", "akkus-2"), ziel("Akkus", "akkus", false, "technik"), ziel("Plan [alt]", "plan-alt")];
    const loese = verweisAufloeser(ziele);
    expect(verweisSchnipsel(ziele[0], "", loese)).toEqual({ vor: "[[Akkus]]", nach: "" });
    expect(verweisSchnipsel(ziele[0], "Text", loese)).toEqual({ vor: "[[Akkus|", nach: "]]" });
    expect(verweisSchnipsel(ziele[1], "", loese).vor).toBe("[[akkus-2|Akkus]]");
    expect(verweisSchnipsel(ziele[2], "", loese).vor).toBe("[Akkus](/b/technik/akkus)");
    expect(verweisSchnipsel(ziele[3], "", loese).vor).toBe("[[plan-alt|Plan  alt]]");
  });

  it("nur Seiten, die der Akteur lesen darf; die Freigabe nur ihren Bereich; nichts aus dem Papierkorb", () => {
    const db = testDb();
    const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
    const intern = bereichAnlegen(db, ADMIN, { name: "Intern", lesen: [GRUPPE.iuk], schreiben: [GRUPPE.iuk] });
    const a = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "[[Geheim]] [[Weg]]" });
    seiteAnlegen(db, IUK, { bereichId: intern.id, titel: "Geheim" });
    const weg = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Weg" });
    seiteLoeschen(db, IUK, weg.id);
    expect(verweisLink(db, IUK, a)("Geheim")).toBe("/b/intern/geheim");
    expect(verweisLink(db, NUTZER, a)("Geheim")).toBeNull();
    expect(verweisLink(db, IUK, a)("Weg")).toBeNull();
    const f = freigabeOeffnen(db, freigabeEinschalten(db, ADMIN, funk.id, null).freigabe.token!)!;
    expect(verweisziele(db, f.akteur, funk.id).map((z) => z.titel)).toEqual(["Kanäle"]);
    seiteAendern(db, IUK, a.id, { revision: 1, titel: "Funkkanäle" });
    expect(verweisLink(db, IUK, a)("Kanäle")).toBe("/b/funk/kanaele");
    bereichAendern(db, ADMIN, funk.id, { slug: "sprechfunk" });
    expect(verweisLink(db, IUK, a)("Funkkanäle")).toBe("/b/sprechfunk/kanaele");
  });
});

describe("interne Links in der Leseansicht", () => {
  const link = linkInFreigabe("TOKEN", ["funk", "frueher"], "wiki.example:3000");
  it.each([
    ["/b/funk/kanaele", "/o/TOKEN/kanaele"], ["/b/frueher/kanaele#gruppen", "/o/TOKEN/kanaele#gruppen"], ["/b/funk", "/o/TOKEN"],
    ["https://wiki.example:3000/b/funk/kanaele", "/o/TOKEN/kanaele"], [`https://wiki.example:3000/dateien/${UUID}`, `/o/TOKEN/dateien/${UUID}`],
    ["/b/anderer/seite", null], ["/b/funk/kanaele/bearbeiten", null], ["/papierkorb", null], ["https://wiki.example:3000/", null],
    ["https://example.org/b/funk/x", "https://example.org/b/funk/x"], ["mailto:a@example.org", "mailto:a@example.org"], ["#oben", "#oben"], ["akkus", "akkus"],
  ])("%s → %s", (href, soll) => expect(link(href)).toBe(soll));
});

describe("Dateien einer neuen Seite", () => {
  it("tauscht Platzhalter; was fehlt, fällt samt leerer Zeile weg", () => {
    const [a, b] = [platzhalterId(0.1), platzhalterId(0.9)];
    const text = `Oben\n![Plan](/dateien/${a})\nSiehe [Liste](/dateien/${b}) und ![alt](/dateien/${UUID})\n\nUnten`;
    expect(setzeDateien(text, new Map([[a, `/dateien/${UUID}`], [b, "/dateien/x"]]))).toBe(`Oben\n![Plan](/dateien/${UUID})\nSiehe [Liste](/dateien/x) und ![alt](/dateien/${UUID})\n\nUnten`);
    expect(setzeDateien(text)).toBe(`Oben\nSiehe  und ![alt](/dateien/${UUID})\n\nUnten`);
    expect(setzeDateien("ohne\n\n")).toBe("ohne\n\n");
  });
});
