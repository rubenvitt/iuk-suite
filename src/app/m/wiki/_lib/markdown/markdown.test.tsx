import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { gliederung, markdownAlsHtml, MarkdownInhalt, parseMarkdown, sichererLink, sicheresBild, vergleichsSumme, zeilenVergleich } from ".";

const UUID = "0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4";
const react = (text: string, o: Parameters<typeof MarkdownInhalt>[0] = {}) => renderToStaticMarkup(<MarkdownInhalt text={text} {...o} />);
/** Beide Darstellungen — jede Sicherheitszusage muss für beide gelten. */
const beide = (text: string) => [react(text), markdownAlsHtml(text)];

describe("Markdown: Sicherheit", () => {
  it("kein rohes HTML, in keiner Darstellung", () => {
    for (const html of beide(`<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n**<b>fett</b>**`)) {
      expect(html).not.toMatch(/<script|<img src=x|<b>/i);
      expect(html).toContain("&lt;script&gt;");
    }
  });

  it.each([
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox", "file:///etc/passwd", "//evil.example/x", "/\\evil.example", "\u0001javascript:alert(1)",
  ])("Link %j wird Text", (ziel) => {
    for (const html of beide(`[klick](${ziel})`)) {
      expect(html).not.toContain("<a");
      expect(html).toContain("klick");
    }
  });

  it("erlaubte Links: http(s), mailto, relativ, Anker; extern mit rel und neuem Fenster", () => {
    expect(sichererLink("https://example.org/a?b=1")).toBe("https://example.org/a?b=1");
    expect(sichererLink("mailto:leitung@example.org")).toBe("mailto:leitung@example.org");
    expect(sichererLink("/b/funk/kanaele")).toBe("/b/funk/kanaele");
    expect(sichererLink("#rufnamen")).toBe("#rufnamen");
    expect(sichererLink("../andere")).toBe("../andere");
    for (const html of beide("[Seite](https://example.org)")) {
      expect(html).toMatch(/<a href="https:\/\/example.org" target="_blank" rel="noopener noreferrer nofollow">Seite<\/a>/);
    }
    expect(react("[a](/b/x)")).toContain(`<a href="/b/x">a</a>`);
  });

  it("Bilder nur aus dem Wiki oder relativ; fremde Hosts werden zum Alternativtext", () => {
    expect(sicheresBild(`/dateien/${UUID}`)).toBe(`/dateien/${UUID}`);
    expect(sicheresBild("bilder/plan.png")).toBe("bilder/plan.png");
    for (const fremd of ["https://tracker.example/p.gif", "//tracker.example/p.gif", "/api/v1/bereiche", "/dateien/../../etc", "javascript:x.png", "data:image/png;base64,AAAA"]) {
      expect(sicheresBild(fremd)).toBeNull();
      for (const html of beide(`![Plan](${fremd})`)) {
        expect(html).not.toContain("<img");
        expect(html).toContain("Plan");
      }
    }
    expect(react(`![Plan](/dateien/${UUID})`)).toContain(`<img src="/dateien/${UUID}" alt="Plan"`);
  });

  it("die Leseansicht bildet Dateipfade auf ihre Adresse ab", () => {
    const html = react(`![Plan](/dateien/${UUID}) [PDF](/dateien/${UUID})`, { dateiUrl: (id) => `/o/TOKEN/dateien/${id}` });
    expect(html).toContain(`src="/o/TOKEN/dateien/${UUID}"`);
    expect(html).toContain(`href="/o/TOKEN/dateien/${UUID}"`);
  });

  it("Attribute sind maskiert", () => {
    const html = markdownAlsHtml(`[x](/a"onmouseover="alert(1))\n\n![a"b](bild.png)`);
    expect(html).not.toMatch(/"onmouseover=/);
    expect(html).toContain(`alt="a&quot;b"`);
  });

  it("bösartige Eingaben blockieren nicht", () => {
    const start = Date.now();
    parseMarkdown("*".repeat(50_000));
    parseMarkdown("[".repeat(20_000) + "x" + "](".repeat(5_000));
    parseMarkdown("> ".repeat(5_000) + "tief");
    parseMarkdown(Array.from({ length: 2_000 }, (_, i) => `${" ".repeat(i % 40)}- p`).join("\n"));
    parseMarkdown("_a ".repeat(30_000));
    expect(Date.now() - start).toBeLessThan(3_000);
  });
});

describe("Markdown: Darstellung", () => {
  it("Überschriften mit eindeutigen Ankern; `#` wird `<h2>` (Versatz 1)", () => {
    const html = react("# Funk\n\n## Gruppen im Digitalfunk\n\n## Gruppen im Digitalfunk\n\n#### tief");
    expect(html).toContain(`<h2 id="funk">`);
    expect(html).toContain(`<h3 id="gruppen-im-digitalfunk">`);
    expect(html).toContain(`<h3 id="gruppen-im-digitalfunk-2">`);
    expect(html).toContain(`<h4 id="tief">`);
    expect(react("# A", { ebeneVersatz: 0 })).toContain(`<h1 id="a">`);
  });

  it("die benutzten Ebenen rücken lückenlos nach oben, auch in Kästen", () => {
    expect(react("## A\n\n### B")).toContain(`<h2 id="a">A</h2><h3 id="b">B</h3>`);
    expect(markdownAlsHtml("# A\n\n### B\n\n> [!hinweis]\n> ### C")).toMatch(/<h2 id="a">.*<h3 id="b">.*<h3 id="c">/);
    expect(gliederung("### Nur tief")).toEqual([{ stufe: 1, titel: "Nur tief", id: "nur-tief" }]);
  });

  it("[[Titel]] und [[Titel|Text]] in beiden Darstellungen; unbekannt bleibt Text, ohne Auflösung auch", () => {
    const o = { seitenLink: (z: string) => (z === "Akkus" ? `/b/funk/akkus?"x` : null) };
    for (const html of [react("[[Akkus]] [[Akkus|**so**]] [[Weg]]", o), markdownAlsHtml("[[Akkus]] [[Akkus|**so**]] [[Weg]]", o)]) {
      expect(html).toContain(`<a href="/b/funk/akkus?&quot;x">Akkus</a> <a href="/b/funk/akkus?&quot;x">**so**</a> <span class="md-fehlt">Weg</span>`);
    }
    expect(react("[[Akkus]] `[[Akkus]]` \\[[x]] [[]]")).toBe(`<div class="md"><p>Akkus <code>[[Akkus]]</code> [[x]] [[]]</p></div>`);
    expect(react("| a |\n| --- |\n| [[Akkus\\|Laden]] |", o)).toContain(">Laden</a>");
    expect(gliederung("# Zu [[Akkus|Laden]]")[0].titel).toBe("Zu Laden");
  });

  it("Gliederung: Überschriften der obersten Ebene mit denselben Ankern", () => {
    expect(gliederung("# Ü1\n\n> ## im Zitat\n\n## Rückfall & Ablauf\n\n### Wechsel")).toEqual([
      { stufe: 1, titel: "Ü1", id: "ue1" },
      { stufe: 2, titel: "Rückfall & Ablauf", id: "rueckfall-ablauf" },
      { stufe: 3, titel: "Wechsel", id: "wechsel" },
    ]);
  });

  it("fett, kursiv, durchgestrichen, Code; snake_case bleibt Text", () => {
    const html = react("**fett** *kursiv* _auch_ ~~weg~~ `a < b` datei_name_lang");
    expect(html).toContain("<strong>fett</strong>");
    expect(html).toContain("<em>kursiv</em>");
    expect(html).toContain("<em>auch</em>");
    expect(html).toContain("<del>weg</del>");
    expect(html).toContain("<code>a &lt; b</code>");
    expect(html).toContain("datei_name_lang");
  });

  it("Listen: verschachtelt, nummeriert mit Start, Aufgaben", () => {
    const html = markdownAlsHtml("- eins\n  - zwei\n- drei\n\n3. c\n4. d\n\n- [x] erledigt\n- [ ] offen");
    expect(html).toContain("<ul><li>eins<ul><li>zwei</li></ul></li><li>drei</li></ul>");
    expect(html).toContain(`<ol start="3"><li>c</li><li>d</li></ol>`);
    expect(html).toContain(`<ul class="md-aufgaben"><li class="an"><span class="kasten" role="img" aria-label="erledigt">✓</span>erledigt</li><li><span class="kasten" role="img" aria-label="offen"></span>offen</li></ul>`);
  });

  it("Tabellen mit Ausrichtung und `\\|` in Zellen", () => {
    const html = markdownAlsHtml("| Zweck | Gruppe |\n| --- | ---: |\n| Führung | TMO 1 |\n| a \\| b | c |");
    expect(html).toContain(`<div class="md-tabelle"><table><thead><tr><th>Zweck</th><th style="text-align:right">Gruppe</th></tr></thead>`);
    expect(html).toContain("<td>a | b</td>");
  });

  it("Codeblock bleibt wörtlich; Hinweis- und Achtung-Kästen; Zitat", () => {
    const html = markdownAlsHtml("```bash\n**kein fett** <x>\n```\n\n> [!hinweis] Akkus prüfen.\n> Zweite Zeile\n\n> [!ACHTUNG] PIN nie notieren.\n\n> Nur ein Zitat");
    expect(html).toContain(`<pre class="md-code" data-sprache="bash"><code>**kein fett** &lt;x&gt;</code></pre>`);
    expect(html).toContain(`<div class="md-kasten md-hinweis" role="note"><span class="md-kasten-titel">Hinweis</span><p>Akkus prüfen. Zweite Zeile</p></div>`);
    expect(html).toContain(`<div class="md-kasten md-achtung" role="note"><span class="md-kasten-titel">Achtung</span><p>PIN nie notieren.</p></div>`);
    expect(html).toContain("<blockquote><p>Nur ein Zitat</p></blockquote>");
  });

  it("nackte Adressen werden Links, harte Umbrüche, Hervorhebung der Suche", () => {
    expect(markdownAlsHtml("siehe https://example.org/x.")).toContain(`<a href="https://example.org/x" target="_blank" rel="noopener noreferrer nofollow">https://example.org/x</a>.`);
    expect(markdownAlsHtml("a  \nb")).toContain("<p>a<br>b</p>");
    expect(react("Akku und AKKU", { hervorheben: "akku" })).toContain("<mark>Akku</mark> und <mark>AKKU</mark>");
  });
});

describe("Zeilenvergleich", () => {
  it("findet die geänderten Zeilen", () => {
    const v = zeilenVergleich("a\nb\nc\nd", "a\nB\nc\nd\ne");
    expect(v.map((z) => `${z.art[0]}${z.zeile}`)).toEqual(["ga", "wb", "nB", "gc", "gd", "ne"]);
    expect(vergleichsSumme(v)).toEqual({ neu: 2, weg: 1 });
    expect(v[1]).toMatchObject({ altNr: 2, neuNr: null });
  });

  it("riesige Unterschiede: alles ersetzt statt einer riesigen Tabelle", () => {
    const alt = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
    const neu = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
    expect(vergleichsSumme(zeilenVergleich(alt, neu))).toEqual({ neu: 3000, weg: 3000 });
  });
});
