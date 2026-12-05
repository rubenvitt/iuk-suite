import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * `test-hilfen.ts` IST NUR FÜR TESTS: es legt In-Memory-Datenbanken an und leert den Stand auf
 * globalThis. Ein Produktionsmodul, das es importiert, zöge `better-sqlite3`-Testaufbau und
 * Migrationen in den Server-Bündel. Geprüft wird jede Datei unter `src`, die kein Test ist.
 */
const SRC = join(process.cwd(), "src");

function dateien(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const pfad = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : dateien(pfad);
    return /\.(ts|tsx)$/.test(e.name) ? [pfad] : [];
  });
}

/** Der Modulname: `…/test-hilfen`, auch mit Endung. */
const ZIEL = String.raw`["'](?:[^"']*/)?test-hilfen(?:\.[cm]?[jt]sx?)?["']`;
/**
 * Jede Art, das Modul in den Bündel zu ziehen: `import … from`, `export … from`, `import "…"` (nur
 * Wirkung), `import("…")` und `require("…")`. `export … from` trägt dasselbe `from` wie der Import.
 */
const BEZUG = new RegExp(String.raw`(?:\bfrom\s+|\bimport\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)` + ZIEL);
const beziehtSich = (quelltext: string) => BEZUG.test(quelltext);

describe("test-hilfen.ts", () => {
  it("wird von keinem Produktionsmodul importiert", () => {
    const fremde = dateien(SRC)
      .filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test-hilfen.ts"))
      .filter((p) => beziehtSich(readFileSync(p, "utf8")))
      .map((p) => relative(SRC, p));
    expect(fremde).toEqual([]);
  });

  it("der Wächter greift: ein Test-Import wird erkannt", () => {
    const test = readFileSync(join(__dirname, "stand.test.ts"), "utf8") + readFileSync(join(__dirname, "autoEnde.test.ts"), "utf8");
    expect(beziehtSich(test)).toBe(true);
  });

  it.each([
    `import { leereStand } from "./test-hilfen";`,
    `import type { X } from "@/app/m/feedback/_lib/quiz/test-hilfen";`,
    `export { leereStand } from "./test-hilfen";`,
    `export * from '../quiz/test-hilfen.ts';`,
    `import "./test-hilfen";`,
    `const h = await import("./test-hilfen");`,
    `const h = await import(\n  "./test-hilfen"\n);`,
    `const h = require("./test-hilfen.js");`,
  ])("erkennt %s", (zeile) => {
    expect(beziehtSich(zeile)).toBe(true);
  });

  it.each([
    `import { x } from "./test-hilfen-extra";`,
    `import { x } from "./meine-test-hilfen";`,
    `// test-hilfen.ts ist nur für Tests`,
  ])("lässt %s stehen", (zeile) => {
    expect(beziehtSich(zeile)).toBe(false);
  });
});
