import type { Session } from "next-auth";
import { describe, expect, it } from "vitest";
import { ADMIN, GRUPPE, IUK, NUTZER, person, UAV } from "./testAkteure";
import { auszugAus, ftsAnfrage } from "./suche";
import { suiteSuche } from "./suiteSuche";
import { testDb } from "./testDb";
import { bereichAnlegen, seiteAendern, seiteAnlegen, seiteLoeschen, suchen } from "./vorgaenge";

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  const drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Akkus der Handfunkgeräte", inhalt: "Vor jedem Dienst die **Akkus** prüfen." });
  seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "Akkus und Vorflug", inhalt: "Lagerspannung 3,85 V je Zelle." });
  return { db, funk, drohnen };
}

describe("Suche", () => {
  it("nur in lesbaren Bereichen; ein genannter fremder Bereich liefert nichts", () => {
    const { db, drohnen } = aufbau();
    expect(suchen(db, NUTZER, "akkus").map((t) => t.titel)).toEqual(["Akkus der Handfunkgeräte"]);
    expect(suchen(db, NUTZER, "akkus", { bereichId: drohnen.id })).toEqual([]);
    expect(suchen(db, UAV, "akkus").map((t) => t.titel).sort()).toEqual(["Akkus der Handfunkgeräte", "Akkus und Vorflug"]);
    expect(suchen(db, person([GRUPPE.uav]), "akkus")).toEqual([]);
  });

  it("Präfix, Groß/klein und Umlaute egal; der Auszug markiert den Treffer ohne Markdown-Zeichen", () => {
    const { db } = aufbau();
    expect(suchen(db, NUTZER, "HANDFUNK")).toHaveLength(1);
    expect(suchen(db, NUTZER, "handfunkgerate")).toHaveLength(1);
    const [t] = suchen(db, NUTZER, "dienst");
    expect(t.auszug.filter((a) => a.treffer).map((a) => a.text)).toEqual(["Dienst"]);
    expect(t.auszug.map((a) => a.text).join("")).not.toContain("**");
  });

  it("folgt Änderungen und dem Papierkorb", () => {
    const { db, funk } = aufbau();
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Rufnamen", inhalt: "alt" });
    seiteAendern(db, IUK, s.id, { revision: 1, inhalt: "Kennzahl neu" });
    expect(suchen(db, NUTZER, "alt")).toEqual([]);
    expect(suchen(db, NUTZER, "kennzahl")).toHaveLength(1);
    seiteLoeschen(db, IUK, s.id);
    expect(suchen(db, NUTZER, "kennzahl")).toEqual([]);
  });

  it("FTS-Syntax in der Eingabe ist nur Text", () => {
    expect(ftsAnfrage(`akku" OR titel:* NEAR(`)).toBe(`"akku"* "OR"* "titel"* "NEAR"*`);
    expect(ftsAnfrage("  -- ")).toBeNull();
    const { db } = aufbau();
    expect(() => suchen(db, NUTZER, `"; DROP TABLE seiten; --`)).not.toThrow();
    expect(suchen(db, NUTZER, "")).toEqual([]);
  });

  it("Auszug: Marker werden zu Teilen", () => {
    expect(auszugAus("vor \u0002Akku\u0003 nach")).toEqual([{ text: "vor ", treffer: false }, { text: "Akku", treffer: true }, { text: " nach", treffer: false }]);
  });

  it("suiteweite Suche: ohne Zugang null, sonst Treffer mit Pfad auf die Seite", () => {
    const { db } = aufbau();
    const sitzung = (groups: string[]) => ({ user: { id: "s", name: "S", groups, fachgruppen: [], isAdmin: false }, expires: "x" }) as Session;
    expect(suiteSuche("akkus", null, db)).toBeNull();
    expect(suiteSuche("akkus", sitzung(["helfer"]), db)).toBeNull();
    const antwort = suiteSuche("akkus", sitzung(["wiki-nutzer"]), db)!;
    expect(antwort.treffer).toEqual([expect.objectContaining({ titel: "Akkus der Handfunkgeräte", pfad: "/b/funk/akkus-der-handfunkgeraete", merkmale: [{ etikett: "Bereich", wert: "Funk" }] })]);
  });
});
