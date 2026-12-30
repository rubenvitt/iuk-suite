import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * DIE BAUFORM DES ZUGANGSSCHUTZES (IDA-505). lagerbuch steht mit `requiresAuth: false` in der Registry, der
 * Proxy schützt also nichts, und ein Riegel nur im Layout genügt nicht: meldet eine RSC-Anfrage die Layouts im
 * `Next-Router-State-Tree` als vorhanden, rendert Next allein das Seitensegment. Deshalb ist der Riegel die
 * erste Anweisung jeder Seite UND jedes Layouts der Verwaltung. Die Wirkung misst
 * `e2e/verwaltungsriegel.spec.ts`.
 */
const WURZEL = "src/app/m/lagerbuch/verwaltung";
const dateien = readdirSync(WURZEL, { recursive: true, encoding: "utf8" })
  .filter((p) => /(^|\/)(page|layout|template|default)\.tsx$/.test(p)).sort();
const ohneKommentare = (q: string) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("lagerbuch: jede Fläche der Verwaltung trägt ihren Riegel selbst", () => {
  it("die Menge ist nicht leer", () => {
    expect(dateien.filter((p) => p.endsWith("page.tsx")).length).toBeGreaterThanOrEqual(38);
  });
  it.each(dateien)("%s ruft await requireLagerbuchAdmin() vor allem anderen", (datei) => {
    const rumpf = ohneKommentare(readFileSync(join(WURZEL, datei), "utf8")).split(/^export default /m)[1] ?? "";
    // Davor nur der Host-Riegel und das Lesen der Köpfe.
    expect(rumpf).toMatch(
      /^async function \w+\([\s\S]*?\)\s*\{\s*(const kopf = await headers\(\);\s*)?(requireLagerbuchHost\((kopf|await headers\(\))\);\s*)?(const \w+ = )?await requireLagerbuchAdmin\(\);/,
    );
  });
});
