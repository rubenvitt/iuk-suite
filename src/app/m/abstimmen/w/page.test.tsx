import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";

vi.mock("../_actions/wahl", () => ({ stimmzettelOeffnen: vi.fn(), stimmeAbgeben: vi.fn() }));

const { default: WahlSeite, metadata } = await import("./page");
const { Wahlkabine } = await import("./Wahlkabine");

/**
 * `/w`: die eine Adresse der Stimmabgabe. Der Server sieht hier keinen Code — nicht im Pfad, nicht in der Query,
 * und das Fragment schickt der Browser nie. Alles Weitere entscheidet die `Wahlkabine` im Browser.
 */
describe("Stimmabgabe-Seite", () => {
  it("rendert die Wahlkabine und liest weder Query noch Parameter", () => {
    expect((WahlSeite() as ReactElement).type).toBe(Wahlkabine);
    const quelle = readFileSync(join(process.cwd(), "src/app/m/abstimmen/w/page.tsx"), "utf8");
    expect(quelle).not.toMatch(/searchParams|params|redirect\(/);
  });

  it("sendet keinen Referrer und will nicht in Suchmaschinen", () => {
    expect(metadata.referrer).toBe("no-referrer");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
