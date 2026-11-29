import { describe, expect, it } from "vitest";
import { demoBogenHtml } from "./bogen";
import type { DemoErgebnis } from "./vorbereiten";

const ERGEBNIS: DemoErgebnis = {
  original: { id: "rtw", name: "RTW 1" },
  teams: [
    { team: "A", fahrzeugId: "k1", name: "RTW 1 – Team A", code: "AAAA-AAAA" },
    { team: "B", fahrzeugId: "k2", name: "RTW 1 – Team B", code: "BBBB-BBBB" },
  ],
  orte: [
    { art: "handlager", ortId: "handlager", name: "Handlager", code: "CCCC-CCCC" },
    { art: "schrank", ortId: "s1", name: "Schrank <1>", code: "DDDD-DDDD" },
    { art: "entnahmebox", ortId: "entnahmebox", name: "Entnahmebox", code: "EEEE-EEEE" },
  ],
};

describe("demoBogenHtml", () => {
  it("zeigt je Code einen Kasten mit 'Dienstabend', Beschriftung und der Adresse /t/<code>", async () => {
    const html = await demoBogenHtml(ERGEBNIS, "https://uebung.example/");
    expect(html.match(/class="kasten"/g)).toHaveLength(5);
    expect(html.match(/<div class="band">Dienstabend<\/div>/g)).toHaveLength(5);
    expect(html.match(/<svg/g)).toHaveLength(5);
    for (const code of ["AAAA-AAAA", "BBBB-BBBB", "CCCC-CCCC", "DDDD-DDDD", "EEEE-EEEE"]) {
      expect(html).toContain(`https://uebung.example/t/${code}`);
    }
    // Reihenfolge: Teams, Handlager, Schränke, Entnahmebox.
    const stellen = ["RTW 1 – Team A", "RTW 1 – Team B", "Handlager", "Schrank &lt;1&gt;", "Entnahmebox"]
      .map((text) => html.indexOf(`>${text}<`));
    expect(stellen.every((s) => s > 0)).toBe(true);
    expect([...stellen].sort((a, b) => a - b)).toEqual(stellen);
    expect(html).toContain("size: 210mm 297mm");
  });

  it("enthält das Wort 'Demo' nicht", async () => {
    expect((await demoBogenHtml(ERGEBNIS, "https://uebung.example")).toLowerCase()).not.toContain("demo");
  });
});
