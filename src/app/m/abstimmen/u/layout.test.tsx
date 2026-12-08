import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import UmfrageLayout from "./layout";

/**
 * Die Hülle der Umfrage trägt die Zusagen der öffentlichen Ansicht (wie `w/layout.test.tsx`, Entwurf
 * `docs/design/feedback-oeffentliche-ansicht.md` §3.11), die alle unsichtbar brechen können:
 *
 * 1. randlos — die 3px-Fahne läuft von Fensterkante zu Fensterkante;
 * 2. antd-frei — kleines Route-JS auf einem fremden Handy, und keine Compound-Falle (Falle 1, 7). Das gilt auch
 *    für das `Formular` aus `_ui/umfrage`, das die Route zieht (und der Baukasten als Vorschau);
 * 3. das Formular läuft im Browser: es zieht nichts Serverseitiges (Datenbank, `node:`), nur die Action;
 * 4. Tippflächen und Felder mindestens 56px.
 */
const verzeichnis = fileURLToPath(new URL(".", import.meta.url));
const formularPfad = join(verzeichnis, "..", "_ui", "umfrage", "Formular.tsx");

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

const quellen = [...dateien(verzeichnis), formularPfad].map((p) => ({ p, code: ohneKommentare(readFileSync(p, "utf8")) }));

function huelle() {
  return UmfrageLayout({ children: null }) as ReactElement<{ style?: Record<string, unknown> }>;
}

describe("Umfrage-Hülle: randlos", () => {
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

describe("Umfrage: Routenbudget", () => {
  it("findet die Dateien der Route", () => {
    expect(quellen.map((q) => q.p.slice(verzeichnis.length))).toEqual(
      expect.arrayContaining(["layout.tsx", join("[geheimnis]", "page.tsx"), join("[geheimnis]", "qr.png", "route.ts")]),
    );
  });

  it("keine Datei der Route und nicht das Formular importiert antd oder seine Nachbarn", () => {
    for (const { p, code } of quellen) {
      expect(code, p).not.toMatch(/["']antd(\/[^"']*)?["']/);
      expect(code, p).not.toMatch(/["']@ant-design\//);
      expect(code, p).not.toMatch(/AntdProvider|ConfigProvider/);
    }
  });

  it("das Formular ist eine Client-Komponente ohne Serverabhängigkeit", () => {
    const formular = quellen.find((q) => q.p === formularPfad)!.code;
    expect(formular).toMatch(/^["']use client["'];/);
    expect(formular).not.toMatch(/from\s+["']node:/);
    expect(formular).not.toMatch(/from\s+["'][^"']*_db\//);
    expect(formular).not.toMatch(/from\s+["'][^"']*core\/(audit|db|auth|turnstile\/server)/);
    expect(formular).not.toMatch(/from\s+["'][^"']*umfrage\/(abfragen|schreiben|seite)["']/);
  });

  it("die Hülle lädt das eigene Stylesheet mit `--ab-*`, hell und dunkel über data-theme", () => {
    const layout = quellen.find((q) => q.p.endsWith("layout.tsx") && !q.p.includes("["))!.code;
    expect(layout).toMatch(/import\s+["']\.\.\/_ui\/oeffentlich\.css["']/);
    const css = readFileSync(join(verzeichnis, "umfrage.module.css"), "utf8");
    expect(ohneKommentare(css)).not.toMatch(/var\(--ant-/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it("Tippflächen, Felder und Knöpfe sind mindestens 56px hoch", () => {
    const css = ohneKommentare(readFileSync(join(verzeichnis, "umfrage.module.css"), "utf8"));
    for (const klasse of ["flaeche", "kachel", "feld", "knopf"]) {
      const block = new RegExp(`\\.${klasse}\\b[^{]*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      const hoehe = /min-height:\s*(\d+)px/.exec(block)?.[1];
      expect(Number(hoehe), klasse).toBeGreaterThanOrEqual(56);
    }
    for (const [, px] of css.matchAll(/min-height:\s*(\d+)px/g)) expect(Number(px)).toBeGreaterThanOrEqual(56);
  });

  it("weniger Bewegung schaltet Animationen ab", () => {
    expect(readFileSync(join(verzeichnis, "umfrage.module.css"), "utf8")).toMatch(/prefers-reduced-motion: reduce/);
  });
});
