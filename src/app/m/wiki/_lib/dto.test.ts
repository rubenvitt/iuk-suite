import { describe, expect, it } from "vitest";
import { apiDatei, apiRevision, apiSeite, apiSeitenbaum } from "./dto";
import { ADMIN, IUK, GRUPPE } from "./testAkteure";
import { testDb } from "./testDb";
import { bereichAnlegen, revisionenLesen, seiteAendern, seiteAnlegen, seitenbaum } from "./vorgaenge";

describe("Abbilder für API und MCP", () => {
  it("tragen keine Namen von Bearbeitenden", () => {
    const db = testDb();
    const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
    const s = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle", inhalt: "**x**" });
    const neu = seiteAendern(db, IUK, s.id, { revision: 1, inhalt: "**y**", notiz: "geändert" });
    const aus = JSON.stringify([apiSeite(neu, { html: true }), revisionenLesen(db, IUK, s.id).map(apiRevision), apiSeitenbaum(seitenbaum(db, IUK, funk.id))]);
    expect(neu.geaendertVonName).toBe("Funkerin");
    expect(aus).not.toMatch(/Funkerin|sub-iuk|von_?name|vonName|geaendert_?von/i);
    expect(apiSeite(neu, { html: true })).toMatchObject({ revision: 2, markdown: "**y**", html: `<div class="md"><p><strong>y</strong></p></div>` });
  });

  it("eine Datei bringt ihren Markdown-Schnipsel mit", () => {
    const d = { id: "x", seiteId: "s", name: "Plan [neu].png", mime: "image/png", art: "bild" as const, groesse: 1, angelegtAm: 0, pfad: "/dateien/x" };
    expect(apiDatei(d).markdown).toBe("![Plan neu.png](/dateien/x)");
  });
});
