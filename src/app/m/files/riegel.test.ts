import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * DIE BAUFORM DES ZUGANGSSCHUTZES (IDA-505). files steht mit `requiresAuth: false` in der Registry, der Proxy
 * schützt also nichts, und ein Riegel nur im Layout genügt nicht: meldet eine RSC-Anfrage das Layout im
 * `Next-Router-State-Tree` als vorhanden, rendert Next allein das Seitensegment. Deshalb stehen Hostrolle und
 * Zugriff als erste Anweisungen in jeder Seite UND jedem Layout. Die Wirkung misst
 * `e2e/verwaltungsriegel.spec.ts`.
 */
const WURZEL = "src/app/m/files/(verwaltung)";
const dateien = readdirSync(WURZEL, { recursive: true, encoding: "utf8" })
  .filter((p) => /(^|\/)(page|layout|template|default)\.tsx$/.test(p)).sort();
const ohneKommentare = (q: string) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("files: jede Fläche der Verwaltung trägt ihren Riegel selbst", () => {
  it("die Menge ist nicht leer", () => {
    expect(dateien.filter((p) => p.endsWith("page.tsx")).length).toBeGreaterThanOrEqual(5);
  });
  it.each(dateien)("%s prüft Hostrolle und Zugriff vor allem anderen", (datei) => {
    const rumpf = ohneKommentare(readFileSync(join(WURZEL, datei), "utf8")).split(/^export default /m)[1] ?? "";
    expect(rumpf).toMatch(
      /^async function \w+\([\s\S]*?\)\s*\{\s*requireRolle\("verwaltung", await headers\(\)\);\s*await requireFilesAccess\(\);/,
    );
  });
});
