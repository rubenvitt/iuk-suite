import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FACH_BREITE_MM, FACH_HOEHE_MM, FACH_KARTE_BREITE_MM, FACH_KARTE_HOEHE_MM, FACH_MIN_PT, FACH_RAND_MM, FACH_SEITENNAME,
} from "../../../_lib/fachEtikettMasse";

const css = readFileSync(join(__dirname, "..", "druck.css"), "utf8");
const regel = (kopf: string) => css.slice(css.indexOf(`${kopf} {`)).split("}")[0]!;

/** Die Wirkung auf Papier misst `e2e/lagerbuch-fachetiketten.spec.ts`. */
describe("Fachetikett: Stylesheet und Maße", () => {
  it("nennt dieselben Zahlen", () => {
    expect(regel(`@page ${FACH_SEITENNAME}`)).toContain(`size: ${FACH_BREITE_MM}mm ${FACH_HOEHE_MM}mm`);
    expect(regel(`@page ${FACH_SEITENNAME}`)).toContain(`margin: ${FACH_RAND_MM}mm`);
    expect(regel(".lb-fachbogen")).toContain(`page: ${FACH_SEITENNAME}`);
    expect(regel(".lb-fachkarte")).toContain(`width: ${FACH_KARTE_BREITE_MM}mm`);
    expect(regel(".lb-fachkarte")).toContain(`height: ${FACH_KARTE_HOEHE_MM}mm`);
    expect(regel(".lb-fachName")).toContain(`${FACH_MIN_PT}pt`);
  });

  it("lässt die Karte in den Satzspiegel passen, zwei aber nicht", () => {
    const hoehe = FACH_HOEHE_MM - 2 * FACH_RAND_MM;
    expect(FACH_KARTE_BREITE_MM).toBeLessThanOrEqual(FACH_BREITE_MM - 2 * FACH_RAND_MM);
    expect(FACH_KARTE_HOEHE_MM).toBeLessThan(hoehe);
    expect(2 * FACH_KARTE_HOEHE_MM).toBeGreaterThan(hoehe);
  });
});
