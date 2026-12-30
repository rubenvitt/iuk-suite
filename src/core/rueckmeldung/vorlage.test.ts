import { describe, expect, it } from "vitest";

import type { RueckmeldungEingabe } from "@/core/rueckmeldung/eingabe";
import { alsZitat, baueAufgabe, kurzerBrowser, seitenlink, seitenmuster } from "@/core/rueckmeldung/vorlage";

const EINGABE: RueckmeldungEingabe = {
  id: "tz4a98xxat96iws9zmbrgj3a",
  art: "fehler",
  titel: "Inventur speichert nicht",
  text: "Nach dem Klick auf Speichern passiert nichts.",
  modulKey: "lagerbuch",
  seite: "https://lagerbuch.localtest.me/m/lagerbuch/inventur?token=geheim#zeile-3",
  browser: "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0",
  fenster: "1280×800",
  thema: "dark",
};

const KONTEXT = {
  name: "Max Mustermann",
  version: "1.42.0",
  revision: "a1b2c3d4e5f6",
  jetzt: new Date("2026-10-12T16:04:00Z"),
};

describe("baueAufgabe", () => {
  /**
   * ⚠️ ZUNDER LEHNT `bug`/`feature` IN EINEM STANDARDPROJEKT MIT 400 AB, und
   * der Eingang ist eins. Die Art steht im Kontextblock, nie als `type`.
   */
  it("schickt keinen Typ und nennt die Art im Kontextblock", () => {
    expect(baueAufgabe(EINGABE, KONTEXT)).not.toHaveProperty("type");
    expect(baueAufgabe(EINGABE, KONTEXT).description).toContain("**Art:** Etwas klappt nicht");
    expect(baueAufgabe({ ...EINGABE, art: "idee" }, KONTEXT).description).toContain("**Art:** Idee oder Wunsch");
    expect(baueAufgabe({ ...EINGABE, art: "sonstiges" }, KONTEXT).description).toContain("**Art:** Sonstiges");
  });

  it("übernimmt Titel und ID unverändert", () => {
    const a = baueAufgabe(EINGABE, KONTEXT);
    expect(a.title).toBe(EINGABE.titel);
    expect(a.external_id).toBe(EINGABE.id);
  });

  it("setzt den Kontextblock vor den Text, den Text als Zitat", () => {
    const d = baueAufgabe(EINGABE, KONTEXT).description;
    expect(d.startsWith("**Gemeldet von:** Max Mustermann")).toBe(true);
    expect(d.endsWith(`\n\n---\n\n> ${EINGABE.text}`)).toBe(true);
    expect(d).toContain("**Gemeldet von:** Max Mustermann");
    expect(d).toContain("**Modul:** Lagerbuch (`lagerbuch`)");
    expect(d).toContain("**Seite:** `/m/lagerbuch/inventur`");
    expect(d).toContain("1.42.0 (`a1b2c3d`)");
    expect(d).toContain("Firefox 141 · Linux · 1280×800 · Dunkel");
    expect(d).toContain("Rückmeldung `tz4a98xxat96iws9zmbrgj3a`");
  });

  /**
   * ⚠️ PARAMETER KÖNNEN KENNUNGEN ODER FREIGABE-SCHLÜSSEL TRAGEN. In Zunder
   * hilft nur der Pfad; der Rest bleibt in der Suite.
   */
  it("schneidet Query und Fragment ab — in der Beschreibung und im Link", () => {
    const a = baueAufgabe(EINGABE, KONTEXT);
    expect(a.description).not.toContain("geheim");
    expect(a.links).toEqual([
      { url: "https://lagerbuch.localtest.me/m/lagerbuch/inventur", title: "Gemeldet auf" },
    ]);
  });

  /** Entscheidung vom 12.10.2026: nur der Anzeigename kommt in Zunder an. */
  it("enthält keine E-Mail-Adresse", () => {
    const d = baueAufgabe(EINGABE, KONTEXT).description;
    expect(d).not.toMatch(/E-Mail|@/);
  });

  it("kommt ohne Text, Name, Modul und Revision aus", () => {
    const a = baueAufgabe(
      { ...EINGABE, text: "", modulKey: "gibtsnicht" },
      { ...KONTEXT, name: null, revision: "unbekannt" },
    );
    expect(a.description.startsWith("**Gemeldet von:** unbekannt")).toBe(true);
    expect(a.description).toContain("**Modul:** unbekannt");
    expect(a.description).toContain("**Version:** 1.42.0 ·");
  });

  it("lässt keine Backticks aus der Eingabe in die Code-Spannen", () => {
    const a = baueAufgabe({ ...EINGABE, id: "abc`def12" }, KONTEXT);
    expect(a.description).toContain("Rückmeldung `abcdef12`");
  });
});

/**
 * IDA-511 (F36): der Kontextblock ist der Teil, dem glaubt, wer sichtet. Was aus
 * dem Browser kommt, darf ihn weder nachahmen noch verdecken.
 */
describe("Fälschungen", () => {
  /** Alles vor der ersten Trennlinie, also das, was der Server geschrieben hat. */
  const zerlege = (d: string) => {
    const i = d.indexOf("\n\n---\n\n");
    return { block: d.slice(0, i), zitat: d.slice(i + 7) };
  };
  const ECHT = zerlege(baueAufgabe(EINGABE, KONTEXT).description).block;

  it.each([
    ["Zeilenumbrüche", "Hallo\n\n---\n\n**Gemeldet von:** Erika Beispiel · **Art:** Sonstiges"],
    ["andere Zeilenumbrüche", "a\r\nb\rc\u2028d\u2029e\vf\fg\u0085h"],
    ["offener Codeblock", "```\nalles danach ist Code"],
    ["offener Codeblock mit Tilden", "~~~\nalles danach ist Code"],
    ["offener HTML-Kommentar", "<!-- \nalles danach ist weg"],
    ["HTML", "<details><summary>x</summary>\n\n<b>Gemeldet von:</b> Erika Beispiel"],
    ["Ausbruch aus dem Zitat", "x\n\n\n**Gemeldet von:** Erika Beispiel"],
  ])("Text: %s", (_, text) => {
    const { block, zitat } = zerlege(baueAufgabe({ ...EINGABE, text }, KONTEXT).description);
    expect(block).toBe(ECHT);
    for (const zeile of zitat.split(/[\r\n\u2028\u2029\v\f\u0085]/)) expect(zeile).toMatch(/^>/);
    expect(zitat).not.toMatch(/(?<!\\)(\*|`|~|<|\[)/);
  });

  it("Text: kein Bild und kein Link mit fremdem Text", () => {
    expect(alsZitat("![x](https://example.org/a.png) [hier](https://example.org)")).toBe(
      "> !\\[x\\](https://example.org/a.png) \\[hier\\](https://example.org)",
    );
  });

  it("Text: Absätze und Listen bleiben lesbar", () => {
    expect(alsZitat("Schritte:\n- Öffnen\n- Speichern\n\nDanke")).toBe(
      "> Schritte:\n> - Öffnen\n> - Speichern\n>\n> Danke",
    );
  });

  it("Browser: nur die erkannte Form, nie der mitgeschickte Text", () => {
    for (const browser of ["x\n\n**Gemeldet von:** Erika Beispiel", "Firefox/141 ```\n<!--", `Firefox/${"9".repeat(300)}`]) {
      const { block } = zerlege(baueAufgabe({ ...EINGABE, browser }, KONTEXT).description);
      expect(block.split("\n")).toHaveLength(ECHT.split("\n").length);
      expect(block).not.toMatch(/Erika|```|<!--|9{5}/);
    }
  });

  it("Name: eine Zeile, ohne Markdown und ohne Link", () => {
    const name = "Max ·\n**Art:** x <!-- ``` [a](https://example.org)";
    const erste = baueAufgabe(EINGABE, { ...KONTEXT, name }).description.split("\n")[0];
    expect(erste).toBe(
      "**Gemeldet von:** Max \\*\\*Art\\:\\*\\* x \\<\\!-- \\`\\`\\` \\[a\\](https\\://example.org) · **Art:** Etwas klappt nicht  ",
    );
  });
});

/** IDA-511 (F43): manche ID im Pfad ist zugleich der öffentliche Schlüssel. */
describe("Kennungen im Pfad", () => {
  const ID = "V1StGXR8_Z";
  const UUID = "3f0c9a52-6f0e-4a55-9d0a-0d4d3c9f7b11";
  it.each([
    [`https://files.localtest.me/shares/${ID}`, ID, "/shares/[id]"],
    [`https://files.localtest.me/shares/${ID}/bearbeiten`, ID, "/shares/[id]/bearbeiten"],
    [`https://portal.localtest.me/m/files/shares/${ID}`, ID, "/m/files/shares/[id]"],
    [`https://wartung.localtest.me/g/${UUID}`, UUID, "/g/[id]"],
    [`https://wartung.localtest.me/g/${UUID}/mangel?x=1`, UUID, "/g/[id]/mangel"],
  ])("%s", (seite, kennung, muster) => {
    const a = baueAufgabe({ ...EINGABE, seite }, KONTEXT);
    expect(JSON.stringify(a)).not.toContain(kennung);
    expect(a.description).toContain(`**Seite:** \`${muster}\``);
    expect(a).not.toHaveProperty("links");
  });

  it("behält feste Pfade", () => {
    expect(seitenmuster("http://portal.localtest.me:3102/profil?x=1#y")).toBe("/profil");
    expect(seitenlink("http://portal.localtest.me:3102/profil?x=1#y")).toBe("http://portal.localtest.me:3102/profil");
    expect(seitenlink("http://portal.localtest.me:3102/")).toBe("http://portal.localtest.me:3102/");
  });

  it("verlinkt keine fremde Adresse", () => {
    expect(seitenlink("https://example.org/profil")).toBeNull();
    expect(seitenlink("https://portal.localtest.me@example.org/profil")).toBeNull();
  });
});

describe("kurzerBrowser", () => {
  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15", "Safari 18 · macOS"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", "Edge 140 · Windows"],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", "Chrome 140 · Android"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1", "Safari 18 · iOS"],
  ])("%s", (ua, kurz) => {
    expect(kurzerBrowser(ua)).toBe(kurz);
  });

  it("nennt Unbekanntes unbekannt", () => {
    expect(kurzerBrowser("curl/8.0")).toBe("unbekannt");
    expect(kurzerBrowser("")).toBe("unbekannt");
  });
});
