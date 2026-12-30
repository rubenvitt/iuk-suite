import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dateiAntwort } from "../../_lib/dateiAntwort";
import type { LeseDaten } from "../../_lib/leseansicht";
import { Leseansicht, LinkUngueltig } from "./Leseansicht";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv_-";
const BILD = "0f8fad5b-d9cb-469f-a165-70867728950e";

const daten = (mehr: Partial<LeseDaten> = {}): LeseDaten => ({
  bereich: "Funk und Kommunikation",
  liste: [{ slug: "kanaele", titel: "Kanäle", tiefe: 0 }, { slug: "akkus", titel: "Akkus", tiefe: 1 }],
  seite: { slug: "kanaele", titel: "Kanäle", inhalt: `# Rufgruppen\n\nTMO 1 für die Führung.\n\n![Karte](/dateien/${BILD})`, geaendertAm: Date.UTC(2026, 11, 20, 12) },
  suche: "",
  bereichSlugs: ["funk"],
  ziele: [],
  ...mehr,
});

describe("Leseansicht", () => {
  it("Marke, Bereich, Suche als GET-Formular, Seitenliste mit aktueller Seite, Stand", () => {
    const html = renderToStaticMarkup(<Leseansicht token={TOKEN} daten={daten()} />);
    expect(html).toContain("Bereitstand");
    expect(html).toContain("<h1");
    expect(html).toContain("Funk und Kommunikation");
    expect(html).toMatch(new RegExp(`<form[^>]*action="/o/${TOKEN}"[^>]*method="get"`));
    expect(html).toContain('name="q"');
    expect(html).toMatch(new RegExp(`href="/o/${TOKEN}/kanaele"[^>]*aria-current="page"`));
    expect(html).toContain(`href="/o/${TOKEN}/akkus"`);
    expect(html).toContain("Stand 20. Dezember 2026");
    expect(html).not.toMatch(/ant-/);
  });

  it("Bilder kommen über den Link, nicht über die App", () => {
    const html = renderToStaticMarkup(<Leseansicht token={TOKEN} daten={daten()} />);
    expect(html).toContain(`src="/o/${TOKEN}/dateien/${BILD}"`);
    expect(html).not.toContain(`src="/dateien/`);
  });

  it("mit Suche: Treffer behalten ?q=, Fundstellen sind markiert, „Nichts gefunden“ ohne Treffer", () => {
    const html = renderToStaticMarkup(<Leseansicht token={TOKEN} daten={daten({ suche: "TMO", liste: [{ slug: "kanaele", titel: "Kanäle", tiefe: 0 }] })} />);
    expect(html).toContain(`href="/o/${TOKEN}/kanaele?q=TMO"`);
    expect(html).toContain("<mark>TMO</mark>");
    expect(html).toContain('value="TMO"');
    const leer = renderToStaticMarkup(<Leseansicht token={TOKEN} daten={daten({ suche: "xyz", liste: [], seite: null })} />);
    expect(leer).toContain("Nichts gefunden");
  });

  it("Überschriften unter dem Artikeltitel; Links in den Bereich führen über den Link, andere interne sind Text", () => {
    const inhalt = "## Gruppen\n\n[a](/b/funk/akkus) [b](/b/intern/x) [c](https://wiki.example/b/funk/akkus) [[Akkus|Laden]] [[Geheim]]";
    const html = renderToStaticMarkup(<Leseansicht token={TOKEN} host="wiki.example" daten={daten({
      seite: { slug: "kanaele", titel: "Kanäle", inhalt, geaendertAm: 0 }, ziele: [{ titel: "Akkus", slug: "akkus", pfad: "akkus", hier: true, bereich: "Funk" }],
    })} />);
    expect(html).toContain(`<h3 id="gruppen">`);
    expect(html).toContain(`<a href="/o/${TOKEN}/akkus">a</a> b <a href="/o/${TOKEN}/akkus">c</a> <a href="/o/${TOKEN}/akkus">Laden</a> <span class="md-fehlt">Geheim</span>`);
    expect(html).not.toContain("/b/");
  });

  it("ungültiger Link: ein Satz, kein Weg", () => {
    const html = renderToStaticMarkup(<LinkUngueltig />);
    expect(html).toContain("Dieser Link ist nicht mehr gültig.");
    expect(html).not.toContain("<a");
  });
});

describe("Auslieferung einer Datei", () => {
  it("Typ aus der Tabelle, nosniff, CSP; ein Anhang als Download; fehlt die Datei, null", async () => {
    const ordner = mkdtempSync(join(tmpdir(), "wiki-auslieferung-"));
    try {
      const pfad = join(ordner, "x");
      writeFileSync(pfad, "%PDF-1.4");
      const r = (await dateiAntwort({ id: BILD, seiteId: BILD, name: "Funkkarte Süd.pdf", mime: "application/pdf", art: "anhang", groesse: 8, angelegtAm: 0, pfad: "" }, pfad))!;
      expect(r.headers.get("content-type")).toBe("application/pdf");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(r.headers.get("content-disposition")).toBe(`attachment; filename="Funkkarte S_d.pdf"; filename*=UTF-8''Funkkarte%20S%C3%BCd.pdf`);
      const bild = (await dateiAntwort({ id: BILD, seiteId: BILD, name: "k.png", mime: "image/png", art: "bild", groesse: 8, angelegtAm: 0, pfad: "" }, pfad))!;
      expect(bild.headers.get("content-disposition")).toMatch(/^inline;/);
      expect(await dateiAntwort({ id: BILD, seiteId: BILD, name: "k.png", mime: "image/png", art: "bild", groesse: 8, angelegtAm: 0, pfad: "" }, join(ordner, "fehlt"))).toBeNull();
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});
