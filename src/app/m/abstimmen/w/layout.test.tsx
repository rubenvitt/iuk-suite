import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import StimmabgabeLayout from "./layout";

/**
 * Die Hülle der Stimmabgabe trägt die Zusagen der öffentlichen Ansicht (Vorbild `feedback/f/layout.test.tsx`,
 * Entwurf `docs/design/feedback-oeffentliche-ansicht.md` §3.11), die alle unsichtbar brechen können:
 *
 * 1. randlos — die 3px-Fahne läuft von Fensterkante zu Fensterkante;
 * 2. antd-frei — kleines Route-JS auf einem fremden Handy, und keine Compound-Falle (Falle 1, 7);
 * 3. der Stimmzettel läuft im Browser: er darf nichts ziehen, was `node:crypto` braucht (`codes.ts`,
 *    `abfragen.ts` als Wert) — sonst bricht der Build oder, schlimmer, ein Server-Geheimnis wandert mit.
 */
const verzeichnis = fileURLToPath(new URL(".", import.meta.url));

function dateien(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return dateien(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Kommentare raus: die Begründung DARF antd nennen, der Code nicht. */
function ohneKommentare(quelle: string): string {
  return quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

const quellen = dateien(verzeichnis).map((p) => ({ p, code: ohneKommentare(readFileSync(p, "utf8")) }));

function huelle() {
  return StimmabgabeLayout({ children: null }) as ReactElement<{ style?: Record<string, unknown> }>;
}

describe("Stimmabgabe-Hülle: randlos", () => {
  it("setzt weder Maximalbreite noch Innenabstand", () => {
    const style = huelle().props.style ?? {};
    for (const s of ["maxWidth", "padding", "paddingLeft", "paddingRight", "paddingInline"]) {
      expect(style[s]).toBeUndefined();
    }
  });

  it("die Hülle selbst bleibt ein <main>", () => {
    expect(huelle().type).toBe("main");
  });
});

describe("Stimmabgabe: Routenbudget", () => {
  it("findet die Dateien der Route", () => {
    expect(quellen.map((q) => q.p.slice(verzeichnis.length))).toEqual(
      expect.arrayContaining([
        "layout.tsx", "page.tsx", "Wahlkabine.tsx", "Stimmzettel.tsx", join("[code]", "page.tsx"), join("[code]", "Weiter.tsx"),
      ]),
    );
  });

  it("keine Datei der Route importiert antd oder seine Nachbarn", () => {
    for (const { p, code } of quellen) {
      expect(code, p).not.toMatch(/["']antd(\/[^"']*)?["']/);
      expect(code, p).not.toMatch(/["']@ant-design\//);
      expect(code, p).not.toMatch(/AntdProvider|ConfigProvider/);
    }
  });

  it("Stimmzettel, Wahlkabine und Weiterleitung ziehen nichts Serverseitiges in den Browser", () => {
    for (const name of ["Stimmzettel.tsx", "Wahlkabine.tsx", "Weiter.tsx"]) {
      const insel = quellen.find((q) => q.p.endsWith(name))!.code;
      expect(insel, name).toMatch(/^["']use client["'];/);
      expect(insel, name).not.toMatch(/from\s+["']node:/);
      expect(insel, name).not.toMatch(/from\s+["'][^"']*wahl\/codes["']/);
      expect(insel, name).not.toMatch(/from\s+["'][^"']*_db\//);
      // `abfragen.ts` nur als Typ.
      for (const zeile of insel.split("\n").filter((z) => /wahl\/abfragen["']/.test(z))) {
        expect(zeile, name).toMatch(/^import type /);
      }
    }
  });

  it("die Hülle lädt das eigene Stylesheet mit `--ab-*`, hell und dunkel über data-theme", () => {
    const layout = quellen.find((q) => q.p.endsWith("layout.tsx") && !q.p.includes("["))!.code;
    expect(layout).toMatch(/import\s+["']\.\.\/_ui\/oeffentlich\.css["']/);
    const css = readFileSync(join(verzeichnis, "..", "_ui", "oeffentlich.css"), "utf8");
    expect(css).toMatch(/:root\[data-theme="light"\]/);
    expect(css).toMatch(/:root\[data-theme="dark"\]/);
    expect(css).not.toMatch(/prefers-color-scheme/);
    expect(ohneKommentare(css)).not.toMatch(/var\(--ant-/);
  });
});
